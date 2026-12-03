
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import { randomUUID } from "node:crypto";

const getStatus = async (name, type = "BOOKING") => {
  const status = await Status.findOne({
    name,
    type,
    deletedAt: null,
  });

  if (!status) {
    throw new Error(`STATUS_NOT_FOUND_${name}`);
  }

  return status;
};

// ==========================================
// ACCEPT BOOKING
// ==========================================

export const acceptBooking = async (barberUserId, bookingId) => {
  const booking = await Booking.findOne({
    _id: bookingId,
    barberId: barberUserId,
    deletedAt: null,
  });

  if (!booking) {
    throw new Error("BOOKING_NOT_FOUND");
  }

  const pendingStatus = await getStatus("PENDING_BARBER");

  if (String(booking.statusId) !== String(pendingStatus._id)) {
    throw new Error("INVALID_STATE");
  }

  if (!booking.holdExpiresAt || new Date(booking.holdExpiresAt) <= new Date()) {
    const expiredStatus = await getStatus("EXPIRED");

    await Booking.findByIdAndUpdate(
      bookingId,
      {
        statusId: expiredStatus._id,
        holdExpiresAt: null,
      },
      { new: true }
    );

    throw new Error("TIMER_EXPIRED");
  }

  const pendingCustomerStatus = await getStatus("PENDING_CUSTOMER");

  const newHoldExpiresAt = new Date(Date.now() + 3 * 60 * 1000);

  const updatedBooking = await Booking.findByIdAndUpdate(
    bookingId,
    {
      statusId: pendingCustomerStatus._id,
      holdExpiresAt: newHoldExpiresAt,
    },
    { new: true }
  );

  return {
    bookingId: updatedBooking._id,
    status: "PENDING_CUSTOMER",
    holdExpiresAt: newHoldExpiresAt,
    message: "Booking accepted. Customer has 3 minutes to pay the deposit.",
  };
};

// ==========================================
// REJECT BOOKING
// ==========================================

export const rejectBooking = async (barberUserId, bookingId, reason) => {
  const booking = await Booking.findOne({
    _id: bookingId,
    barberId: barberUserId,
    deletedAt: null,
  });

  if (!booking) {
    throw new Error("BOOKING_NOT_FOUND");
  }

  const pendingStatus = await getStatus("PENDING_BARBER");

  if (String(booking.statusId) !== String(pendingStatus._id)) {
    throw new Error("INVALID_STATE");
  }

  const rejectedStatus = await getStatus("REJECTED");

  const updatedBooking = await Booking.findByIdAndUpdate(
    bookingId,
    {
      statusId: rejectedStatus._id,
      cancelReason: reason,
      holdExpiresAt: null,
    },
    { new: true }
  );

  return {
    bookingId: updatedBooking._id,
    status: "REJECTED",
    reason,
    message: "Booking rejected successfully.",
  };
};

// ==========================================
// PAY BOOKING DEPOSIT
// ==========================================

export const payDeposit = async (customerId, bookingId) => {
  const booking = await Booking.findOne({
    _id: bookingId,
    customerId,
    deletedAt: null,
  });

  if (!booking) {
    throw new Error("BOOKING_NOT_FOUND");
  }

  const pendingCustomerStatus = await getStatus("PENDING_CUSTOMER");

  if (String(booking.statusId) !== String(pendingCustomerStatus._id)) {
    throw new Error("INVALID_STATE");
  }

  if (!booking.holdExpiresAt || new Date(booking.holdExpiresAt) <= new Date()) {
    const expiredStatus = await getStatus("EXPIRED");

    await Booking.findByIdAndUpdate(
      bookingId,
      {
        statusId: expiredStatus._id,
        holdExpiresAt: null,
      },
      { new: true }
    );

    throw new Error("TIMER_EXPIRED");
  }

  const confirmedStatus = await getStatus("CONFIRMED");

  // Generate appointment code after successful payment verification.
  const appointmentCode = `TRM-${randomUUID()
    .replaceAll("-", "")
    .slice(0, 12)
    .toUpperCase()}`;

  // Confirm booking and save appointment code.
  const updatedBooking = await Booking.findOneAndUpdate(
    {
      _id: bookingId,
      customerId,
      statusId: pendingCustomerStatus._id,
      deletedAt: null,
    },
    {
      $set: {
        statusId: confirmedStatus._id,
        appointmentCode,
        holdExpiresAt: null,
      },
    },
    { new: true }
  );

  if (!updatedBooking) {
    throw new Error("BOOKING_CONFIRMATION_FAILED");
  }

  return {
    bookingId: updatedBooking._id,
    status: "CONFIRMED",
    appointmentCode: updatedBooking.appointmentCode,
    message: "Deposit paid. Booking confirmed.",
  };
};
