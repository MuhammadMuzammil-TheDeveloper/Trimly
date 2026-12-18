import * as bookingRepository from "../../repository/bookingRepository.js";
import * as queueRepository from "../../repository/bookingQueueRepository.js";
import {
  ACTIVE_BOOKING_GRACE_MINUTES,
  BUFFER_MINUTES,
  CUSTOMER_ACTIVE_STATUSES,
  HOLD_STATUSES,
} from "../../config/bookingRules.js";

// A customer may have one booking or queue entry at a time, with any barber.
const serviceEndedAt = (booking) => {
  const date = new Date(booking.bookingDate).toISOString().slice(0, 10);
  const end = new Date(`${date}T00:00:00.000+05:00`);
  const [hours, minutes] = booking.endTime.split(":").map(Number);
  // endTime includes the cleanup buffer.
  end.setTime(end.getTime() + (hours * 60 + minutes - BUFFER_MINUTES) * 60000);
  return end;
};

const stillActive = (booking, now) => {
  if (HOLD_STATUSES.includes(booking.statusId.name)) {
    return Boolean(booking.holdExpiresAt) && new Date(booking.holdExpiresAt) > now;
  }
  return (
    serviceEndedAt(booking).getTime() + ACTIVE_BOOKING_GRACE_MINUTES * 60000 >
    now.getTime()
  );
};

export const assertNoActiveBooking = async (customerId) => {
  const now = new Date();
  const bookings = await bookingRepository.findBookingsByCustomerInStatuses(
    customerId,
    CUSTOMER_ACTIVE_STATUSES,
  );
  const booking = bookings.find((b) => stillActive(b, now));

  const waiting = booking
    ? []
    : await queueRepository.findWaitingEntries({ customerId });
  const entry = waiting.find((e) => {
    const date = new Date(e.bookingDate).toISOString().slice(0, 10);
    return new Date(`${date}T${e.startTime}:00.000+05:00`) > now;
  });

  if (booking || entry) {
    const error = new Error("CUSTOMER_HAS_ACTIVE_BOOKING");
    error.details = booking
      ? { bookingId: String(booking._id) }
      : { queueId: String(entry._id) };
    throw error;
  }
};
