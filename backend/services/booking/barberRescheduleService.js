import * as bookingRepository from "../../repository/bookingRepository.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as barberScheduleRepository from "../../repository/barberScheduleRepository.js";
import * as barberBreakRepository from "../../repository/barberBreakRepository.js";
import * as barberLeaveRepository from "../../repository/barberLeaveRepository.js";
import * as refundRepository from "../../repository/refundRepository.js";
import * as notifications from "../notification/notificationService.js";
import { leaveWindowsOn, overlapsLeave } from "./bookingFlowService.js";
import {
  isDateTooFar,
  loadSalonHours,
  salonRefusal,
} from "./salonHoursService.js";
import {
  advanceQueue,
  barberLockKey,
  closeQueueForBooking,
} from "./queuePromotionService.js";
import {
  BUFFER_MINUTES,
  MAX_CLOSING_OVERSHOOT_MINUTES,
  isBlockingStatus,
} from "../../config/bookingRules.js";
import { withLock } from "../../utils/keyedLock.js";
import { ensureDepositPayment } from "./depositPaymentService.js";
import { restorePointsQuietly } from "../customer/loyaltyService.js";

// How long the customer has to answer a proposed time (working-hours bookings).
export const RESCHEDULE_RESPONSE_MINUTES = 5;
// A barber cannot move an appointment that starts within this time, and the
// new time must be at least this far away.
export const RESCHEDULE_CUTOFF_MINUTES = 60;

const DAYS_OF_WEEK = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

const toMinutes = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

const toTime = (minutes) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

const dayOf = (value) => new Date(value).toISOString().slice(0, 10);

const startsAt = (date, time) => new Date(`${date}T${time}:00.000+05:00`);

// A problem with the proposed time itself (as opposed to a system failure).
const slotError = (code) => Object.assign(new Error(code), { slotRule: true });

const getStatus = async (name, type = "BOOKING") => {
  const status = await bookingRepository.findBookingStatus(name, type);
  if (!status) throw new Error(`STATUS_NOT_FOUND_${name}`);
  return status;
};

const clearedProposal = {
  rescheduleReason: null,
  rescheduleProposedDate: null,
  rescheduleProposedStartTime: null,
  rescheduleProposedEndTime: null,
};

// Applies the same rules as a new booking (working day and hours, breaks,
// leave, other bookings) to a proposed time. The appointment keeps its length,
// including the cleanup buffer. Returns the new end time.
const validateNewSlot = async ({
  booking,
  date,
  startTime,
  leadMinutes,
  barberUserId = booking.barberId,
}) => {
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(`${date}T00:00:00.000Z`)) ||
    dayOf(`${date}T00:00:00.000Z`) !== date
  ) {
    throw slotError("INVALID_DATE");
  }
  if (
    typeof startTime !== "string" ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)
  ) {
    throw slotError("INVALID_START_TIME");
  }

  if (startsAt(date, startTime).getTime() - Date.now() < leadMinutes * 60000) {
    throw slotError("NEW_TIME_TOO_SOON");
  }
  if (isDateTooFar(date)) {
    throw slotError("DATE_TOO_FAR");
  }

  const length = toMinutes(booking.endTime) - toMinutes(booking.startTime);
  const buffer = booking.bufferMinutes ?? BUFFER_MINUTES;
  const start = toMinutes(startTime);
  const end = start + length;
  const serviceEnd = end - buffer;
  if (end > 24 * 60) throw slotError("INVALID_BOOKING_DURATION");

  const barber = await barberProfileRepository.findProfileByUserId(
    barberUserId,
  );
  if (!barber) throw slotError("BARBER_NOT_FOUND");

  if (
    barber.unavailableFrom &&
    barber.unavailableTo &&
    date >= dayOf(barber.unavailableFrom) &&
    date <= dayOf(barber.unavailableTo)
  ) {
    throw slotError("BARBER_UNAVAILABLE_ON_DATE");
  }

  const schedule = await barberScheduleRepository.findScheduleByDay(
    barber._id,
    DAYS_OF_WEEK[new Date(`${date}T00:00:00.000Z`).getUTCDay()],
  );
  if (!schedule || schedule.isWorkingDay === false) {
    throw slotError("BARBER_NOT_WORKING_THIS_DAY");
  }

  const opens = toMinutes(schedule.startTime);
  const closes = toMinutes(schedule.endTime);
  if (
    start < opens ||
    start >= closes ||
    serviceEnd - closes > MAX_CLOSING_OVERSHOOT_MINUTES
  ) {
    throw slotError("OUTSIDE_WORKING_HOURS");
  }

  const salonProblem = salonRefusal(
    await loadSalonHours(booking.branchId),
    date,
    start,
    serviceEnd,
  );
  if (salonProblem) throw slotError(salonProblem);

  // The weekly scheduled break (schedule.breakStart / breakEnd) is deliberately
  // not checked: it is on hold pending a team decision.

  const dayBreaks = await barberBreakRepository.findBreaksByDate(
    barber._id,
    date,
  );
  if (
    dayBreaks.some(
      (b) =>
        start < toMinutes(b.endTime) && serviceEnd > toMinutes(b.startTime),
    )
  ) {
    throw slotError("BARBER_ON_BREAK");
  }

  const leaves = await barberLeaveRepository.findLeavesByProfileId(barber._id);
  if (overlapsLeave(leaveWindowsOn(leaves, date), start, serviceEnd)) {
    throw slotError("BARBER_ON_LEAVE");
  }

  const dateStart = new Date(`${date}T00:00:00.000Z`);
  const startTimeText = startTime;
  const endTime = toTime(end);
  const overlapping = await bookingRepository.findOverlappingBookings({
    barberUserId,
    dateStart,
    dateEnd: new Date(dateStart.getTime() + 24 * 60 * 60 * 1000),
    startTime: startTimeText,
    endTime,
  });
  const taken = overlapping.some(
    (other) =>
      String(other._id) !== String(booking._id) &&
      isBlockingStatus(other.statusId?.name, other.holdExpiresAt),
  );
  if (taken) throw slotError("NEW_SLOT_NOT_AVAILABLE");

  return { endTime, exceedsWorkingHours: serviceEnd > closes };
};

// Can this barber take the booking at its current date and time? Same rules as
// a new booking. Used when the owner substitutes the barber (phase 11).
export const checkSlotForBarber = async (booking, barberUserId) => {
  try {
    const slot = await validateNewSlot({
      booking,
      date: dayOf(booking.bookingDate),
      startTime: booking.startTime,
      leadMinutes: 0,
      barberUserId,
    });
    return { ok: true, ...slot };
  } catch (error) {
    if (error.slotRule) return { ok: false, code: error.message };
    throw error;
  }
};

// ==========================================
// BARBER PROPOSES A NEW TIME
// ==========================================

const propose = async (
  barberUserId,
  bookingId,
  { newDate, newStartTime, reason },
) => {
  const booking = await bookingRepository.findBookingByIdAndBarber(
    bookingId,
    barberUserId,
  );
  if (!booking) throw new Error("BOOKING_NOT_FOUND");

  // Only a paid, confirmed appointment can be moved.
  if (booking.statusId.name !== "CONFIRMED") throw new Error("INVALID_STATE");

  const currentDate = dayOf(booking.bookingDate);
  const untilStart =
    startsAt(currentDate, booking.startTime).getTime() - Date.now();
  // An off-peak customer may answer until 1 hour before the current
  // appointment, so the barber must leave them at least the usual answer time.
  const offPeak = Boolean(booking.isOffPeakBooking);
  const earliest = offPeak
    ? RESCHEDULE_CUTOFF_MINUTES + RESCHEDULE_RESPONSE_MINUTES
    : RESCHEDULE_CUTOFF_MINUTES;
  if (untilStart < earliest * 60000) {
    const error = new Error("TOO_LATE_TO_RESCHEDULE");
    error.details = { cutoffMinutes: earliest, isOffPeakBooking: offPeak };
    throw error;
  }

  const date = newDate || currentDate;
  if (date === currentDate && newStartTime === booking.startTime) {
    throw new Error("NEW_TIME_SAME_AS_CURRENT");
  }

  const slot = await validateNewSlot({
    booking,
    date,
    startTime: newStartTime,
    leadMinutes: RESCHEDULE_CUTOFF_MINUTES,
  });

  const pending = await getStatus("PENDING_CUSTOMER_RESCHEDULE");
  const updated = await bookingRepository.updateBookingIfStatus(
    booking._id,
    booking.statusId._id,
    {
      statusId: pending._id,
      // Off-peak: until 1 hour before the current appointment. If the customer
      // has not answered by then, the appointment stays as it is.
      holdExpiresAt: offPeak
        ? new Date(
            startsAt(currentDate, booking.startTime).getTime() -
              RESCHEDULE_CUTOFF_MINUTES * 60000,
          )
        : new Date(Date.now() + RESCHEDULE_RESPONSE_MINUTES * 60000),
      rescheduleReason: reason,
      rescheduleProposedDate: new Date(`${date}T00:00:00.000Z`),
      rescheduleProposedStartTime: newStartTime,
      rescheduleProposedEndTime: slot.endTime,
    },
  );
  if (!updated) throw new Error("INVALID_STATE");
  return updated;
};

export const barberRescheduleRequest = async (
  barberUserId,
  bookingId,
  proposal,
) => {
  const updated = await withLock(barberLockKey(barberUserId), () =>
    propose(barberUserId, bookingId, proposal),
  );

  await notifications.notifyRescheduleRequested(updated);

  return {
    message: "Reschedule request sent to the customer.",
    bookingId: updated._id,
    status: "PENDING_CUSTOMER_RESCHEDULE",
    reason: updated.rescheduleReason,
    proposed: {
      date: dayOf(updated.rescheduleProposedDate),
      startTime: updated.rescheduleProposedStartTime,
      endTime: updated.rescheduleProposedEndTime,
    },
    holdExpiresAt: updated.holdExpiresAt,
  };
};

// ==========================================
// CUSTOMER ANSWERS
// ==========================================

// The appointment goes back to how it was, at its old time.
const revertToConfirmed = async (booking) => {
  const confirmed = await getStatus("CONFIRMED");
  return bookingRepository.updateBookingIfStatus(
    booking._id,
    booking.statusId._id,
    { statusId: confirmed._id, holdExpiresAt: null, ...clearedProposal },
  );
};

const accept = async (booking) => {
  const date = dayOf(booking.rescheduleProposedDate);
  const startTime = booking.rescheduleProposedStartTime;

  // One barber's bookings are changed one at a time.
  const outcome = await withLock(barberLockKey(booking.barberId), async () => {
    try {
      const slot = await validateNewSlot({
        booking,
        date,
        startTime,
        leadMinutes: 0,
      });
      const confirmed = await getStatus("CONFIRMED");
      const updated = await bookingRepository.updateBookingIfStatus(
        booking._id,
        booking.statusId._id,
        {
          statusId: confirmed._id,
          bookingDate: booking.rescheduleProposedDate,
          startTime,
          endTime: slot.endTime,
          exceedsWorkingHours: slot.exceedsWorkingHours,
          holdExpiresAt: null,
          ...clearedProposal,
        },
      );
      return updated ? { updated } : { stale: true };
    } catch (error) {
      if (!error.slotRule && error.code !== 11000) throw error;
      // The new time cannot be used any more: the appointment stays as it was.
      const reverted = await revertToConfirmed(booking);
      return { failed: reverted, reason: error.slotRule ? error.message : "NEW_SLOT_NOT_AVAILABLE" };
    }
  });

  if (outcome.stale) throw new Error("INVALID_STATE");

  if (outcome.failed) {
    await notifications.notifyRescheduleFailed(
      outcome.failed,
      `The customer accepted, but the new time could not be used (${outcome.reason}). The appointment stays unchanged.`,
    );
    const error = new Error("RESCHEDULE_SLOT_UNAVAILABLE");
    error.details = { reason: outcome.reason };
    throw error;
  }

  const { updated } = outcome;
  await notifications.scheduleAppointmentReminder(updated);
  // The new time now belongs to this customer; the old one is free again.
  await closeQueueForBooking(updated);
  await advanceQueue(updated.barberId);
  await notifications.notifyRescheduleAccepted(updated);

  return {
    message: "Reschedule accepted. Your appointment is confirmed at the new time.",
    bookingId: updated._id,
    status: "CONFIRMED",
    date,
    startTime: updated.startTime,
    endTime: updated.endTime,
  };
};

const reject = async (booking) => {
  const cancelled = await getStatus("CANCELLED");
  const refundStatus = await getStatus("PENDING", "REFUND");
  const payment = await ensureDepositPayment(booking);

  const updated = await bookingRepository.updateBookingIfStatus(
    booking._id,
    booking.statusId._id,
    {
      statusId: cancelled._id,
      isActive: false,
      holdExpiresAt: null,
      cancelReason: "Customer rejected the barber's new time",
      ...clearedProposal,
    },
  );
  if (!updated) throw new Error("INVALID_STATE");

  // The barber asked for the change, so the whole deposit goes back.
  await refundRepository.createRefund({
    bookingId: updated._id,
    paymentId: payment._id,
    amount: updated.depositAmount,
    reason: "Customer rejected reschedule",
    statusId: refundStatus._id,
  });
  await restorePointsQuietly(updated._id, "Reschedule rejected, deposit refunded");

  await advanceQueue(updated.barberId);
  await notifications.notifyRescheduleRejected(updated);

  return {
    message:
      "New time rejected. Your appointment is cancelled and the deposit will be refunded.",
    bookingId: updated._id,
    status: "CANCELLED",
  };
};

export const customerRespondToReschedule = async (
  customerId,
  bookingId,
  action,
) => {
  const booking = await bookingRepository.findBookingForCustomerAction(
    bookingId,
    customerId,
  );
  if (!booking) throw new Error("BOOKING_NOT_FOUND");
  if (
    booking.statusId.name !== "PENDING_CUSTOMER_RESCHEDULE" ||
    !booking.rescheduleProposedDate
  ) {
    throw new Error("INVALID_STATE");
  }

  if (booking.holdExpiresAt && booking.holdExpiresAt <= new Date()) {
    const reverted = await revertToConfirmed(booking);
    if (reverted) await notifications.notifyRescheduleExpired(reverted);
    throw new Error("RESCHEDULE_REQUEST_EXPIRED");
  }

  return action === "ACCEPT" ? accept(booking) : reject(booking);
};

// ==========================================
// NO ANSWER: THE APPOINTMENT STAYS AS IT WAS
// ==========================================

// Run by the cron job.
export const expireReschedules = async () => {
  const due = await bookingRepository.findDueReschedules();
  for (const booking of due) {
    try {
      const reverted = await revertToConfirmed(booking);
      if (reverted) await notifications.notifyRescheduleExpired(reverted);
    } catch (error) {
      console.error("Reschedule expiry error:", error.message);
    }
  }
};
