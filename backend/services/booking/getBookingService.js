import mongoose from "mongoose";
import { presentBookings } from "./customerBookingView.js";
import { checkCancellationEligibility } from "./cancellationEligibilityService.js";
import { getRefundStatus } from "./refundStatusService.js";
import { findBookingsByCustomer } from "../../repository/bookingRepository.js";
import { findBookingByIdAndCustomer } from "../../repository/bookingRepository.js";
import { findReviewByBookingId } from "../../repository/reviewRepository.js";
import { reviewFieldsFor } from "../review/reviewService.js";


export const getMyBookings = async (userId, query = {}) => {
  if (!mongoose.isValidObjectId(userId)) {
    const error = new Error("Invalid customer ID");
    error.statusCode = 400;
    throw error;
  }

  const page = Number(query.page ?? 1);
  const limit = Number(query.limit ?? 10);

  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    const error = new Error(
      "Page must be >= 1 and limit must be between 1 and 100"
    );
    error.statusCode = 400;
    throw error;
  }

  const result = await findBookingsByCustomer(userId, {
    page,
    limit,
  });

  return { ...result, bookings: await presentBookings(result.bookings) };
};

export const getBookingById = async (userId, bookingId) => {
  if (!mongoose.isValidObjectId(userId)) {
    const error = new Error("Invalid customer ID");
    error.statusCode = 400;
    throw error;
  }

  if (!mongoose.isValidObjectId(bookingId)) {
    const error = new Error("Invalid booking ID");
    error.statusCode = 400;
    throw error;
  }

  const booking = await findBookingByIdAndCustomer(
    bookingId,
    userId
  );

  if (!booking) {
    const error = new Error("Booking not found");
    error.statusCode = 404;
    throw error;
  }

  const [view] = await presentBookings([booking]);
  const status = booking.statusId?.name;

  // Cancellation and refund rules stay where they are; these are reads only.
  const canCancel = await checkCancellationEligibility(userId, bookingId)
    .then((result) => result.eligible)
    .catch(() => false);

  let refund = null;
  if (status === "CANCELLED") {
    const result = await getRefundStatus(userId, bookingId);
    refund = { status: result.refundStatus, amount: result.refundAmount };
  }

  return {
    ...view,
    canCancel,
    canReschedule: false, // no customer-initiated move yet
    proposal:
      status === "PENDING_CUSTOMER_RESCHEDULE"
        ? {
            newStartTime: booking.rescheduleProposedStartTime,
            newEndTime: booking.rescheduleProposedEndTime,
            expiresAt: booking.holdExpiresAt,
          }
        : null,
    refund,
    // Additive (M7): lets the app open the review screen from a notification.
    ...reviewFieldsFor(booking, status === "COMPLETED" ? await findReviewByBookingId(bookingId) : null),
  };
};


