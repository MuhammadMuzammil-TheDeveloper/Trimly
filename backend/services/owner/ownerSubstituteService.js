import * as bookingRepository from "../../repository/bookingRepository.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as chatRepository from "../../repository/chatRepository.js";
import { verifyBranchOwnership } from "./ownerSalonBarberService.js";
import { checkSlotForBarber } from "../booking/barberRescheduleService.js";
import { appointmentStartOf } from "../booking/cancellationPolicy.js";
import {
  AUTO_CANCEL_MINUTES,
  cancelWithFullRefund,
  karachiDayStart,
  unassignedReason,
} from "../booking/unassignedBookingService.js";
import { advanceQueue, barberLockKey } from "../booking/queuePromotionService.js";
import { withLock } from "../../utils/keyedLock.js";
import {
  notifyBookingAssigned,
  notifyBookingCancelledBySalon,
  notifyBookingReassigned,
  notifyBookingSubstituted,
  moveAppointmentReminderToBarber,
} from "../notification/notificationService.js";

// Only paid bookings that have not started can be given to another barber.
const SUBSTITUTABLE_STATUSES = ["CONFIRMED", "PENDING_BARBER_APPROVAL"];

const fail = (code, details = null, message = null) => {
  const error = new Error(code);
  if (details) error.details = details;
  if (message) error.humanMessage = message;
  return error;
};

const SLOT_MESSAGES = {
  BARBER_UNAVAILABLE_ON_DATE: "Marked unavailable by the salon on that date",
  BARBER_NOT_WORKING_THIS_DAY: "Has a day off",
  OUTSIDE_WORKING_HOURS: "The appointment is outside their working hours",
  BARBER_ON_BREAK: "On a break at that time",
  BARBER_ON_LEAVE: "On leave at that time",
  NEW_SLOT_NOT_AVAILABLE: "Already has a booking at that time",
  NEW_TIME_TOO_SOON: "The appointment has already started",
  BARBER_NOT_FOUND: "Barber not found",
};

const idOf = (value) => String(value?._id ?? value);

const loadBooking = async (branch, bookingId) => {
  const booking = await bookingRepository.findBookingInBranchWithStatus(
    bookingId,
    branch._id,
  );
  if (!booking) throw fail("BOOKING_NOT_FOUND");
  if (!SUBSTITUTABLE_STATUSES.includes(booking.statusId?.name)) {
    throw fail("INVALID_STATE", { status: booking.statusId?.name });
  }
  if (appointmentStartOf(booking) <= new Date()) throw fail("ALREADY_STARTED");
  return booking;
};

const getStatus = async (name) => {
  const status = await bookingRepository.findBookingStatus(name, "BOOKING");
  if (!status) throw new Error(`STATUS_NOT_FOUND_${name}`);
  return status;
};

// ==========================================
// BOOKINGS THAT NEED A SUBSTITUTE
// ==========================================

// Upcoming paid bookings whose barber is marked unavailable on that day or is
// no longer at the salon. With `barberProfileId` it lists every upcoming
// booking of that barber instead (used before removing a barber).
export const listBookingsNeedingSubstitute = async (
  ownerId,
  branchId,
  { barberProfileId = null } = {},
) => {
  const branch = await verifyBranchOwnership(ownerId, branchId);
  const now = new Date();

  let barberUserId = null;
  if (barberProfileId) {
    const profile =
      await barberProfileRepository.findBarberProfileById(barberProfileId);
    if (!profile) throw new Error("BARBER_NOT_FOUND");
    if (String(profile.currentBranchId) !== String(branch._id)) {
      throw new Error("UNAUTHORIZED");
    }
    barberUserId = profile.userId;
  }

  const [bookings, barbers] = await Promise.all([
    bookingRepository.findSubstitutableBookings({
      branchId: branch._id,
      barberUserId,
      fromDate: karachiDayStart(now),
    }),
    barberProfileRepository.findAllBarbersOfBranch(branch._id),
  ]);
  const profileByUser = new Map(
    barbers.map((b) => [idOf(b.userId), { ...b, currentBranchId: branch._id }]),
  );

  const items = [];
  for (const booking of bookings) {
    const startsAt = appointmentStartOf(booking);
    if (startsAt <= now) continue;

    const reason = unassignedReason(booking, profileByUser.get(idOf(booking.barberId)));
    if (!reason && !barberUserId) continue;

    items.push({
      bookingId: booking._id,
      appointmentCode: booking.appointmentCode,
      status: booking.statusId?.name,
      bookingDate: booking.bookingDate,
      startTime: booking.startTime,
      endTime: booking.endTime,
      services: booking.services,
      depositAmount: booking.depositAmount,
      customer: booking.customerId,
      barber: booking.barberId,
      reason: reason ?? "REQUESTED_BY_OWNER",
      // The system cancels and refunds the booking at this time if nobody
      // has been assigned.
      autoCancelAt: reason
        ? new Date(startsAt.getTime() - AUTO_CANCEL_MINUTES * 60000)
        : null,
    });
  }

  return { count: items.length, bookings: items };
};

// ==========================================
// WHO CAN TAKE THE BOOKING
// ==========================================

// Every other barber of the salon: those who are free at that date and time
// first (customer's earlier barbers, then the better rated), the rest with the
// reason they cannot take it.
export const getSubstituteOptions = async (ownerId, branchId, bookingId) => {
  const branch = await verifyBranchOwnership(ownerId, branchId);
  const booking = await loadBooking(branch, bookingId);

  const barbers = (await barberProfileRepository.findAllBarbersOfBranch(branch._id))
    .filter((b) => b.userId && idOf(b.userId) !== idOf(booking.barberId));

  const completed = await bookingRepository.findBookingStatus("COMPLETED", "BOOKING");
  const visits = completed
    ? await bookingRepository.countCompletedVisitsByBarber(
        booking.customerId?._id ?? booking.customerId,
        barbers.map((b) => b.userId._id),
        completed._id,
      )
    : {};

  const options = [];
  for (const barber of barbers) {
    const check = await checkSlotForBarber(booking, barber.userId._id);
    const previousVisits = visits[idOf(barber.userId)] ?? 0;
    const why = [];
    if (check.ok) {
      why.push("Free at this date and time");
      if (previousVisits > 0) {
        why.push(`Served this customer ${previousVisits} time${previousVisits === 1 ? "" : "s"} before`);
      }
      if (barber.ratingCount > 0) {
        why.push(`Rated ${Number(barber.avgRating).toFixed(1)} from ${barber.ratingCount} reviews`);
      }
    }
    options.push({
      barberProfileId: barber._id,
      barberUserId: barber.userId._id,
      name: barber.userId.name,
      profilePhoto: barber.userId.profilePhoto ?? null,
      specialties: barber.specialties ?? [],
      avgRating: barber.avgRating ?? 0,
      ratingCount: barber.ratingCount ?? 0,
      previousVisits,
      available: check.ok,
      reasonCode: check.ok ? null : check.code,
      reason: check.ok ? null : (SLOT_MESSAGES[check.code] ?? check.code),
      why,
    });
  }

  options.sort(
    (a, b) =>
      Number(b.available) - Number(a.available) ||
      b.previousVisits - a.previousVisits ||
      b.avgRating - a.avgRating ||
      b.ratingCount - a.ratingCount,
  );

  return {
    booking: {
      bookingId: booking._id,
      appointmentCode: booking.appointmentCode,
      bookingDate: booking.bookingDate,
      startTime: booking.startTime,
      endTime: booking.endTime,
      currentBarberId: booking.barberId,
    },
    options,
  };
};

// ==========================================
// ASSIGN A SUBSTITUTE (no answer is needed from anybody)
// ==========================================

export const substituteBarberBooking = async (
  ownerId,
  branchId,
  { bookingId, substituteBarberProfileId, reason },
) => {
  const branch = await verifyBranchOwnership(ownerId, branchId);

  const substitute = await barberProfileRepository.findBarberProfileWithUserById(
    substituteBarberProfileId,
  );
  if (!substitute) throw fail("SUBSTITUTE_BARBER_NOT_FOUND");
  if (String(substitute.currentBranchId) !== String(branch._id)) {
    throw new Error("UNAUTHORIZED");
  }

  const booking = await loadBooking(branch, bookingId);
  const previousBarberId = booking.barberId;
  if (idOf(previousBarberId) === idOf(substitute.userId)) throw fail("SAME_BARBER");

  const cleanReason = String(reason).trim();

  // The new barber's bookings are changed one at a time.
  const updated = await withLock(barberLockKey(substitute.userId._id), async () => {
    const slot = await checkSlotForBarber(booking, substitute.userId._id);
    if (!slot.ok) {
      throw fail(
        "SUBSTITUTE_BARBER_UNAVAILABLE",
        { reason: slot.code },
        SLOT_MESSAGES[slot.code] ?? slot.code,
      );
    }

    const confirmed = await getStatus("CONFIRMED");
    let result;
    try {
      result = await bookingRepository.updateBookingIfStatus(
        booking._id,
        booking.statusId._id,
        {
          barberId: substitute.userId._id,
          // An off-peak booking the old barber had not answered is confirmed
          // by the owner's choice: nobody has to accept it.
          statusId: confirmed._id,
          holdExpiresAt: null,
          exceedsWorkingHours: slot.exceedsWorkingHours,
          substitutedFromBarberId: previousBarberId,
          substitutedAt: new Date(),
          substituteReason: cleanReason,
        },
      );
    } catch (error) {
      if (error.code === 11000) throw fail("SUBSTITUTE_SLOT_CONFLICT");
      throw error;
    }
    if (!result) throw fail("INVALID_STATE");
    return result;
  });

  // The chat follows the booking: the old barber leaves it, the new one joins.
  await chatRepository.replaceBookingParticipant(
    updated._id,
    previousBarberId,
    updated.barberId,
  );
  // The old barber's time is free again.
  await advanceQueue(previousBarberId);

  await notifyBookingSubstituted(updated, {
    barberName: substitute.userId.name,
    reason: cleanReason,
  });
  await notifyBookingAssigned(updated, {
    customerName: booking.customerId?.name,
    reason: cleanReason,
  });
  await notifyBookingReassigned(updated, previousBarberId, { reason: cleanReason });
  // The new barber gets the 1-hour reminder, the old barber does not.
  await moveAppointmentReminderToBarber(updated, previousBarberId);

  return {
    message: "Booking assigned to the substitute barber. The customer was notified.",
    booking: {
      bookingId: updated._id,
      appointmentCode: updated.appointmentCode,
      status: "CONFIRMED",
      bookingDate: updated.bookingDate,
      startTime: updated.startTime,
      endTime: updated.endTime,
      previousBarberId,
      barber: {
        barberProfileId: substitute._id,
        barberUserId: substitute.userId._id,
        name: substitute.userId.name,
      },
      substituteReason: cleanReason,
    },
  };
};

// ==========================================
// NO SUBSTITUTE: THE OWNER CANCELS (full refund)
// ==========================================

export const ownerCancelBooking = async (ownerId, branchId, { bookingId, reason }) => {
  const branch = await verifyBranchOwnership(ownerId, branchId);
  const booking = await loadBooking(branch, bookingId);
  const cleanReason = String(reason).trim();

  const updated = await cancelWithFullRefund(booking, cleanReason);
  if (!updated) throw fail("INVALID_STATE");

  await notifyBookingCancelledBySalon(updated, { reason: cleanReason });

  return {
    message: "Booking cancelled. The customer's deposit is refunded in full.",
    bookingId: updated._id,
    appointmentCode: updated.appointmentCode,
    status: "CANCELLED",
    refundedAmount: updated.depositAmount,
  };
};
