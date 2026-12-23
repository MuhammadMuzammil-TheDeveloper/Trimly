import { randomBytes, randomUUID } from "node:crypto";
import * as bookingRepository from "../../repository/bookingRepository.js";
import * as paymentRepository from "../../repository/paymentRepository.js";
import * as refundRepository from "../../repository/refundRepository.js";
import {
  redeemPointsForBooking,
  restorePointsQuietly,
} from "../customer/loyaltyService.js";
import {
  notifyBookingConfirmed,
  notifyOffPeakRequest,
  notifyOffPeakRejected,
  notifyOwnerOffPeakDeclined,
} from "../notification/notificationService.js";

// A barber has to answer, and a customer has to book, at least this long before.
export const OFF_PEAK_CUTOFF_MINUTES = 60;

const getStatus = async (name, type = "BOOKING") => {
  const status = await bookingRepository.findBookingStatus(name, type);
  if (!status) throw new Error(`STATUS_NOT_FOUND_${name}`);
  return status;
};

export const getAppointmentTime = (date, startTime) =>
  new Date(`${date}T${startTime}:00.000+05:00`);

// Saves the booking and its (mock) deposit payment together. The caller has
// already validated the slot.
export const createPaidOffPeakBooking = async (bookingData) => {
  const pendingStatus = await getStatus("PENDING_BARBER_APPROVAL");
  const paidStatus = await getStatus("SUCCESS", "PAYMENT");

  const booking = await bookingRepository.createPendingBooking({
    ...bookingData,
    statusId: pendingStatus._id,
    appointmentCode: `TRM-${randomBytes(4).toString("hex").toUpperCase()}`,
    isOffPeakBooking: true,
    holdExpiresAt: null,
    isActive: true,
  });

  // The deposit is paid now, so the points are taken now. If anything fails
  // the booking is removed and the points go back.
  try {
    if (booking.loyaltyPointsRedeemed > 0) {
      await redeemPointsForBooking({
        customerId: booking.customerId,
        bookingId: booking._id,
        points: booking.loyaltyPointsRedeemed,
      });
    }
    await paymentRepository.createPayment({
      bookingId: booking._id,
      statusId: paidStatus._id,
      paymentGateway: "JAZZCASH",
      transactionId: `MOCK-${randomUUID()}`,
      amount: booking.depositAmount,
      rawGatewayResponse: { mock: true },
    });
  } catch (error) {
    await restorePointsQuietly(booking._id, "Booking could not be completed");
    await bookingRepository.removeUnpaidBooking(booking._id);
    throw error;
  }

  await notifyOffPeakRequest(booking);
  return booking;
};

export const barberRespondToOffPeak = async (
  barberUserId,
  bookingId,
  action,
  reason = null,
) => {
  if (!["ACCEPT", "REJECT"].includes(action)) throw new Error("INVALID_ACTION");

  const booking = await bookingRepository.findOffPeakBookingForBarber(
    bookingId,
    barberUserId,
  );
  if (!booking) throw new Error("BOOKING_NOT_FOUND");
  if (booking.statusId.name !== "PENDING_BARBER_APPROVAL") {
    throw new Error("INVALID_STATE");
  }

  const startsAt = getAppointmentTime(
    booking.bookingDate.toISOString().slice(0, 10),
    booking.startTime,
  );
  if (Date.now() > startsAt.getTime() - OFF_PEAK_CUTOFF_MINUTES * 60 * 1000) {
    throw new Error("TOO_LATE_TO_ACT");
  }

  const nextStatus = await getStatus(
    action === "ACCEPT" ? "CONFIRMED" : "REJECTED",
  );
  const updated = await bookingRepository.updateBookingIfStatus(
    bookingId,
    booking.statusId._id,
    action === "ACCEPT"
      ? { statusId: nextStatus._id }
      : { statusId: nextStatus._id, cancelReason: reason, isActive: false },
  );
  if (!updated) throw new Error("INVALID_STATE");

  if (action === "ACCEPT") {
    await notifyBookingConfirmed(updated);
    return {
      bookingId: updated._id,
      status: "CONFIRMED",
      message: "Off-peak booking confirmed successfully.",
    };
  }

  const payment = await paymentRepository.findPaymentByBookingId(updated._id);
  if (payment) {
    const refundStatus = await getStatus("PENDING", "REFUND");
    await refundRepository.createRefund({
      bookingId: updated._id,
      paymentId: payment._id,
      amount: updated.depositAmount,
      reason: reason || "Rejected by barber",
      statusId: refundStatus._id,
    });
  }
  await restorePointsQuietly(updated._id, "Barber rejected the booking");
  await notifyOffPeakRejected(updated, reason);
  await notifyOwnerOffPeakDeclined(updated, { byTimeout: false });

  return {
    bookingId: updated._id,
    status: "REJECTED",
    reason,
    message: "Booking rejected and 30% deposit refund initiated.",
  };
};
