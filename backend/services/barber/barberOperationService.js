import Status from "../../model/statusModel.js";
import * as bookingRepository from "../../repository/bookingRepository.js";
import * as userRepository from "../../repository/userRepository.js";
import { withLock } from "../../utils/keyedLock.js";

const getStatus = async (name) => {
  const status = await Status.findOne({ name, type: "BOOKING" });
  if (!status) throw new Error(`STATUS_NOT_FOUND_${name}`);
  return status;
};

// One at a time per barber, so two services cannot be started together.
export const startService = (barberUserId, bookingId, customerPresent) =>
  withLock(`start:${String(barberUserId)}`, () =>
    beginService(barberUserId, bookingId, customerPresent),
  );

const beginService = async (barberUserId, bookingId, customerPresent) => {
  const booking = await bookingRepository.findBookingByIdAndBarber(
    bookingId,
    barberUserId,
  );

  if (!booking) throw new Error("BOOKING_NOT_FOUND");

  if (booking.statusId.name !== "CONFIRMED") {
    throw new Error("INVALID_STATE");
  }

  if (customerPresent !== true) {
    throw new Error("CUSTOMER_NOT_PRESENT");
  }

  const inProgressStatus = await getStatus("IN_PROGRESS");

  const current = await bookingRepository.findOtherBookingInStatus(
    barberUserId,
    inProgressStatus._id,
    bookingId,
  );
  if (current) {
    const error = new Error("ANOTHER_SERVICE_IN_PROGRESS");
    error.details = { bookingId: String(current._id) };
    throw error;
  }

  await bookingRepository.updateBookingStatus(
    bookingId,
    inProgressStatus._id,
  );

  return {
    bookingId,
    status: "IN_PROGRESS",
    message: "Service started successfully.",
  };
};

export const completeService = async (barberUserId, bookingId) => {
  const booking = await bookingRepository.findBookingByIdAndBarber(
    bookingId,
    barberUserId,
  );
  if (!booking) throw new Error("BOOKING_NOT_FOUND");

  if (booking.statusId.name !== "IN_PROGRESS") {
    throw new Error("INVALID_STATE"); // Pehle start karna zaroori hai
  }

  const completedStatus = await getStatus("COMPLETED");
  await bookingRepository.updateBookingStatus(bookingId, completedStatus._id);

  // Loyalty Points: +1 per 100 PKR
  const pointsEarned = Math.floor(booking.totalAmount / 100);
  if (pointsEarned > 0) {
    await userRepository.incrementLoyaltyPoints(
      booking.customerId,
      pointsEarned,
    );
  }

  // TODO: Trigger n8n webhook for review request (FYP-2)

  return {
    bookingId,
    status: "COMPLETED",
    pointsAwarded: pointsEarned,
    message: `Service completed. Customer earned ${pointsEarned} loyalty points.`,
  };
};

export const markNoShow = async (barberUserId, bookingId) => {
  const booking = await bookingRepository.findBookingByIdAndBarber(
    bookingId,
    barberUserId,
  );
  if (!booking) throw new Error("BOOKING_NOT_FOUND");

  // No-show sirf CONFIRMED booking pe ho sakta hai
  if (booking.statusId.name !== "CONFIRMED") {
    throw new Error("INVALID_STATE");
  }

  await bookingRepository.markBookingAsNoShow(bookingId, barberUserId);
  return {
    bookingId,
    status: "NO_SHOW",
    message: "Booking marked as No-Show.",
  };
};