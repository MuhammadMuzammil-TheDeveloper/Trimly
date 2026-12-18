import mongoose from "mongoose";

import { findBookingForCancellation } from "../../repository/bookingRepository.js";

import { checkCancellationEligibility } from "./cancellationEligibilityService.js";

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// What the customer would get back if they cancelled now. A deposit that has
// been paid is never refunded on a customer cancel; before it is paid there
// is nothing to refund and nothing is lost.
export const calculateRefund = async (userId, bookingId) => {
  if (!mongoose.isValidObjectId(userId)) {
    throw createError("Invalid customer ID", 401);
  }

  if (!mongoose.isValidObjectId(bookingId)) {
    throw createError("Invalid booking ID");
  }

  const eligibility = await checkCancellationEligibility(userId, bookingId);

  const booking = await findBookingForCancellation(bookingId, userId);

  if (!booking) {
    throw createError("Booking not found", 404);
  }

  const depositAmount = booking.depositAmount ?? 0;

  if (
    typeof depositAmount !== "number" ||
    !Number.isFinite(depositAmount) ||
    depositAmount < 0
  ) {
    throw createError("Invalid booking deposit amount", 500);
  }

  const forfeits = eligibility.eligible && eligibility.forfeitsDeposit;
  const refunds = eligibility.eligible && eligibility.refundsDeposit;

  let reason = eligibility.reason;
  if (refunds) {
    reason =
      "The salon changed your barber, so your deposit is refunded if you cancel more than 1 hour before the appointment";
  } else if (forfeits) {
    reason = "The deposit is non-refundable if you cancel";
  } else if (eligibility.eligible) {
    reason = "You have not paid the deposit yet, so nothing is charged";
  }

  return {
    bookingId: booking._id,
    appointmentCode: booking.appointmentCode,
    bookingStatus: booking.statusId?.name,
    totalAmount: booking.totalAmount,
    depositAmount,
    cancellationEligible: eligibility.eligible,
    code: eligibility.code,
    depositPaid: eligibility.depositPaid,
    // Nothing comes back when a paid deposit is forfeited.
    refundPercentage: refunds ? 100 : 0,
    estimatedRefundAmount: refunds ? depositAmount : 0,
    forfeitedAmount: forfeits ? depositAmount : 0,
    isLateCancel: eligibility.isLateCancel,
    currency: "PKR",
    reason,
    message: eligibility.eligible
      ? "Estimated refund calculated successfully"
      : "Booking is not eligible for cancellation",
  };
};
