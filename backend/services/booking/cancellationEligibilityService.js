import mongoose from "mongoose";
import { findBookingForCancellation } from "../../repository/bookingRepository.js";
import { STATUS_TYPES } from "../../config/status.js";
import { evaluateCancellation } from "./cancellationPolicy.js";

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

export const checkCancellationEligibility = async (userId, bookingId) => {
  if (!mongoose.isValidObjectId(userId)) {
    throw createError("Invalid customer ID", 401);
  }

  if (!mongoose.isValidObjectId(bookingId)) {
    throw createError("Invalid booking ID");
  }

  const booking = await findBookingForCancellation(bookingId, userId);

  if (!booking) {
    throw createError("Booking not found", 404);
  }

  if (booking.statusId?.type !== STATUS_TYPES.BOOKING) {
    throw createError("Invalid booking status", 409);
  }

  // Same decision the cancel action makes, so the two can never disagree.
  const decision = evaluateCancellation(booking);

  return {
    bookingId: booking._id,
    appointmentCode: booking.appointmentCode,
    status: decision.status,
    eligible: decision.eligible,
    // Why it cannot be cancelled (null when it can), e.g. RESCHEDULE_PENDING.
    code: decision.code,
    reason: decision.reason,
    depositPaid: decision.depositPaid,
    forfeitsDeposit: decision.forfeitsDeposit,
    // True when the salon changed the barber and cancelling now refunds the deposit.
    refundsDeposit: decision.refundsDeposit,
    // True when cancelling now counts as a late cancel (60 minutes or less).
    isLateCancel: decision.eligible && decision.isLateCancel,
    bookingDate: booking.bookingDate,
    startTime: booking.startTime,
  };
};
