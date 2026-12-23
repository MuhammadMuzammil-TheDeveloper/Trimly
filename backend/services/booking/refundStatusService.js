
import mongoose from "mongoose";

import { findBookingForRefundStatus } from "../../repository/bookingRepository.js";
import * as refundRepository from "../../repository/refundRepository.js";
import * as paymentRepository from "../../repository/paymentRepository.js";

import { STATUS_TYPES } from "../../config/status.js";

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

export const getRefundStatus = async (
  userId,
  bookingId
) => {
  // 1. Validate IDs
  if (!mongoose.isValidObjectId(userId)) {
    throw createError("Invalid customer ID", 401);
  }

  if (!mongoose.isValidObjectId(bookingId)) {
    throw createError("Invalid booking ID");
  }

  // 2. Find customer's booking
  const booking = await findBookingForRefundStatus(
    bookingId,
    userId
  );

  if (!booking) {
    throw createError("Booking not found", 404);
  }

  if (
    !booking.statusId ||
    booking.statusId.type !== STATUS_TYPES.BOOKING
  ) {
    throw createError("Invalid booking status", 409);
  }

  // 3. Refund is relevant after cancellation
  if (booking.statusId.name !== "CANCELLED") {
    return {
      bookingId: booking._id,
      appointmentCode: booking.appointmentCode,
      bookingStatus: booking.statusId.name,
      refundStatus: "NOT_APPLICABLE",
      refundAmount: null,
      message: "Booking has not been cancelled",
    };
  }

  // 4. Refunds live in their own collection (the latest one wins).
  const [refund] = await refundRepository.findRefundsByBookingId(bookingId);

  if (refund) {
    return {
      bookingId: booking._id,
      appointmentCode: booking.appointmentCode,
      bookingStatus: "CANCELLED",
      refundStatus: refund.statusId?.name ?? "PENDING",
      refundAmount: refund.amount ?? null,
      refundRecordId: refund._id,
      lastUpdatedAt: refund.updatedAt,
      message: "Refund status retrieved successfully",
    };
  }

  // No refund: either the customer's paid deposit was forfeited, or there
  // was nothing to refund.
  const payment = await paymentRepository.findPaymentByBookingId(booking._id);
  if (payment?.forfeitedAt) {
    return {
      bookingId: booking._id,
      appointmentCode: booking.appointmentCode,
      bookingStatus: "CANCELLED",
      refundStatus: "NOT_REFUNDABLE",
      refundAmount: null,
      forfeitedAmount: payment.amount,
      forfeitedAt: payment.forfeitedAt,
      message: "The deposit was not refunded because you cancelled",
    };
  }

  return {
    bookingId: booking._id,
    appointmentCode: booking.appointmentCode,
    bookingStatus: "CANCELLED",
    refundStatus: "NOT_INITIATED",
    refundAmount: null,
    message: "No refund record found",
  };
};
