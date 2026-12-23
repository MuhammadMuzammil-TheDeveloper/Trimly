import * as bookingRepository from "../../repository/bookingRepository.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as branchRepository from "../../repository/branchRepository.js";
import * as refundRepository from "../../repository/refundRepository.js";
import { appointmentStartOf } from "./cancellationPolicy.js";
import { ensureDepositPayment } from "./depositPaymentService.js";
import { advanceQueue } from "./queuePromotionService.js";
import { restorePointsQuietly } from "../customer/loyaltyService.js";
import {
  notifyBookingCancelledBySalon,
  notifyBookingAutoCancelled,
  notifySubstituteNeeded,
} from "../notification/notificationService.js";

// A paid booking whose barber cannot serve it (the owner marked them
// unavailable, or they left the salon) is cancelled and refunded this long
// before it starts if the owner has not assigned a substitute.
export const AUTO_CANCEL_MINUTES = 120;
// The owner is reminded this long before the start (once).
export const REMINDER_MINUTES = 240;

const DAY_MS = 24 * 60 * 60 * 1000;
const KARACHI_OFFSET_MS = 5 * 60 * 60 * 1000;

// Bookings are stored with the Karachi calendar day at UTC midnight.
export const karachiDayStart = (now = new Date()) =>
  new Date(
    `${new Date(now.getTime() + KARACHI_OFFSET_MS).toISOString().slice(0, 10)}T00:00:00.000Z`,
  );

const dayOf = (value) => new Date(value).toISOString().slice(0, 10);

export const isUnavailableOn = (profile, date) =>
  Boolean(
    profile?.unavailableFrom &&
      profile?.unavailableTo &&
      date >= dayOf(profile.unavailableFrom) &&
      date <= dayOf(profile.unavailableTo),
  );

// Why this booking has no usable barber, or null when it does.
// `profile` is the booking barber's profile (null when it no longer exists).
export const unassignedReason = (booking, profile) => {
  const branchOfProfile = profile?.currentBranchId?._id ?? profile?.currentBranchId;
  if (!profile || String(branchOfProfile) !== String(booking.branchId)) {
    return "BARBER_LEFT_SALON";
  }
  if (isUnavailableOn(profile, dayOf(booking.bookingDate))) {
    return "BARBER_UNAVAILABLE";
  }
  return null;
};

const getStatus = async (name, type = "BOOKING") => {
  const status = await bookingRepository.findBookingStatus(name, type);
  if (!status) throw new Error(`STATUS_NOT_FOUND_${name}`);
  return status;
};

// Cancels a paid booking on the salon's side and refunds the whole deposit.
// Returns null if the booking changed meanwhile.
export const cancelWithFullRefund = async (booking, reason) => {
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
      cancelReason: reason,
    },
  );
  if (!updated) return null;

  await refundRepository.createRefund({
    bookingId: updated._id,
    paymentId: payment._id,
    amount: updated.depositAmount,
    reason: `Cancelled by the salon: ${reason}`,
    statusId: refundStatus._id,
  });

  await restorePointsQuietly(updated._id, "Booking cancelled by the salon");
  await advanceQueue(updated.barberId);
  return updated;
};

// Run by the cron job every minute.
export const processUnassignedBookings = async (now = new Date()) => {
  const bookings = await bookingRepository.findSubstitutableBookings({
    fromDate: karachiDayStart(now),
    toDate: karachiDayStart(new Date(now.getTime() + REMINDER_MINUTES * 60000)),
  });

  const profiles = new Map();
  const owners = new Map();

  for (const booking of bookings) {
    try {
      const minutesToStart = (appointmentStartOf(booking) - now) / 60000;
      if (minutesToStart <= 0 || minutesToStart > REMINDER_MINUTES) continue;

      const barberKey = String(booking.barberId?._id ?? booking.barberId);
      if (!profiles.has(barberKey)) {
        profiles.set(
          barberKey,
          await barberProfileRepository.findProfileByUserId(barberKey),
        );
      }
      if (!unassignedReason(booking, profiles.get(barberKey))) continue;

      const branchKey = String(booking.branchId);
      if (!owners.has(branchKey)) {
        owners.set(
          branchKey,
          (await branchRepository.findBranchById(branchKey))?.ownerId ?? null,
        );
      }
      const ownerId = owners.get(branchKey);

      // The notifications and refund records expect plain ids.
      const flat = {
        ...booking,
        barberId: booking.barberId?._id ?? booking.barberId,
        customerId: booking.customerId?._id ?? booking.customerId,
      };

      if (minutesToStart > AUTO_CANCEL_MINUTES) {
        if (ownerId) {
          await notifySubstituteNeeded(
            ownerId,
            flat,
            new Date(appointmentStartOf(booking).getTime() - AUTO_CANCEL_MINUTES * 60000),
          );
        }
        continue;
      }

      const reason = "No barber was available and no substitute was assigned in time";
      const updated = await cancelWithFullRefund(booking, reason);
      if (!updated) continue;
      await notifyBookingCancelledBySalon(flat, { reason });
      if (ownerId) await notifyBookingAutoCancelled(ownerId, flat);
    } catch (error) {
      console.error("Unassigned booking check error:", error.message);
    }
  }
};
