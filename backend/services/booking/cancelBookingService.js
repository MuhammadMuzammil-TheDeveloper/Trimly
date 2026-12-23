import mongoose from "mongoose";
import {
  findBookingStatus,
  findBookingForCancellation,
  updateBookingCancellation,
} from "../../repository/bookingRepository.js";
import * as paymentRepository from "../../repository/paymentRepository.js";
import * as refundRepository from "../../repository/refundRepository.js";
import { STATUS_TYPES } from "../../config/status.js";
import { advanceQueue } from "./queuePromotionService.js";
import { getRebookInfo } from "./rebookService.js";
import { ensureDepositPayment } from "./depositPaymentService.js";
import { evaluateCancellation } from "./cancellationPolicy.js";
import {
  notifyBookingCancelled,
  notifyOwnerBookingCancelled,
  cancelPendingBookingReminders,
} from "../notification/notificationService.js";
import { restorePointsQuietly } from "../customer/loyaltyService.js";

const createError = (message, statusCode = 400, code = null) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (code) error.code = code;
  return error;
};

// The policy code of a refused cancel decides the HTTP status.
const REFUSAL_STATUS = {
  ALREADY_CANCELLED: 409,
  ALREADY_COMPLETED: 409,
  RESCHEDULE_PENDING: 409,
  INVALID_STATE: 409,
  ALREADY_STARTED: 409,
};

export const cancelBooking = async (userId, bookingId, payload = {}) => {
  if (!mongoose.isValidObjectId(userId))
    throw createError("Invalid customer ID", 401);
  if (!mongoose.isValidObjectId(bookingId))
    throw createError("Invalid booking ID");

  const reason =
    typeof payload.reason === "string" ? payload.reason.trim() : "";
  if (!reason || reason.length > 500)
    throw createError("Cancellation reason must be 1 to 500 characters");

  const booking = await findBookingForCancellation(bookingId, userId);
  if (!booking) throw createError("Booking not found", 404);

  if (booking.statusId?.type !== STATUS_TYPES.BOOKING)
    throw createError("Invalid booking status", 409);

  const decision = evaluateCancellation(booking);
  if (!decision.eligible) {
    throw createError(
      decision.reason,
      REFUSAL_STATUS[decision.code] ?? 409,
      decision.code,
    );
  }

  // 60 minutes or less before the start counts as a late cancel, which feeds
  // the no-show risk score. Earlier cancels are normal.
  const finalReason = decision.isLateCancel
    ? `LATE_CANCEL: ${reason}`
    : reason;

  const cancelledStatus = await findBookingStatus(
    "CANCELLED",
    STATUS_TYPES.BOOKING,
  );
  if (!cancelledStatus)
    throw createError("CANCELLED booking status not found in database", 500);

  const updatedBooking = await updateBookingCancellation(
    bookingId,
    userId,
    booking.statusId._id,
    cancelledStatus._id,
    finalReason,
  );

  if (!updatedBooking)
    throw createError("Booking status changed. Please try again", 409);

  // A paid deposit is kept by the salon: no refund, but the payment record
  // says why, so reports and disputes can tell it from a normal payment.
  if (decision.forfeitsDeposit) {
    const payment = await ensureDepositPayment(booking);
    await paymentRepository.markPaymentForfeited(
      payment._id,
      decision.isLateCancel
        ? "Customer cancelled late"
        : "Customer cancelled",
    );
  }

  // The salon changed the barber and the customer cancelled in time: the whole
  // deposit goes back.
  if (decision.refundsDeposit) {
    const payment = await ensureDepositPayment(booking);
    const refundStatus = await findBookingStatus("PENDING", STATUS_TYPES.REFUND);
    if (!refundStatus)
      throw createError("PENDING refund status not found in database", 500);
    await refundRepository.createRefund({
      bookingId: booking._id,
      paymentId: payment._id,
      amount: booking.depositAmount,
      reason: "Customer cancelled after the salon changed the barber",
      statusId: refundStatus._id,
    });
    await restorePointsQuietly(booking._id, "Booking cancelled, deposit refunded");
  }

  await advanceQueue(booking.barberId);

  await notifyBookingCancelled(booking, {
    reason,
    isLateCancel: decision.isLateCancel,
  });
  await notifyOwnerBookingCancelled(booking, { isLateCancel: decision.isLateCancel });
  // The 1-hour reminders (customer and barber) are no longer needed.
  await cancelPendingBookingReminders(booking._id);

  return {
    bookingId: updatedBooking._id,
    appointmentCode: updatedBooking.appointmentCode,
    status: updatedBooking.statusId.name,
    cancelReason: updatedBooking.cancelReason,
    isLateCancel: decision.isLateCancel,
    depositForfeited: decision.forfeitsDeposit,
    forfeitedAmount: decision.forfeitsDeposit ? booking.depositAmount : 0,
    depositRefunded: decision.refundsDeposit,
    refundedAmount: decision.refundsDeposit ? booking.depositAmount : 0,
    // So the app can reopen the slot screen with the same selection.
    rebook: await getRebookInfo({
      barberId: booking.barberId,
      branchId: booking.branchId,
      bookingDate: booking.bookingDate,
      serviceIds: (booking.services ?? [])
        .map((service) => service.serviceId)
        .filter(Boolean),
    }),
    message: decision.forfeitsDeposit
      ? "Booking cancelled. Your deposit is not refunded."
      : decision.refundsDeposit
        ? "Booking cancelled. Your deposit will be refunded."
        : "Booking cancelled successfully",
  };
};
