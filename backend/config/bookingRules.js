// Single source of truth for booking and slot rules.
// Every service that creates bookings or generates slots must read these values
// so that a slot shown to the customer is never rejected at booking time.

// Cleanup / preparation time added after every booking.
export const BUFFER_MINUTES = 15;

// Slots are generated on a regular grid starting at the barber's opening time.
export const SLOT_GRID_MINUTES = 30;

// After a booking or break ends, an extra slot at the exact end time is only
// offered when the wait until the next grid slot is longer than this.
export const GAP_SNAP_THRESHOLD_MINUTES = 10;

// A booking may start before closing time and run past it, by at most this much.
export const MAX_CLOSING_OVERSHOOT_MINUTES = 60;

// How far ahead a day can be booked, counted from today (Asia/Karachi).
export const MAX_ADVANCE_BOOKING_DAYS = 30;

// How long the customer has to pay the deposit once the barber accepts.
export const PAYMENT_HOLD_MINUTES = 5;

// Statuses that always block a slot.
export const BLOCKING_STATUSES = [
  "CONFIRMED",
  "IN_PROGRESS",
  "COMPLETED",
  "PENDING_CUSTOMER_RESCHEDULE",
  "PENDING_BARBER_APPROVAL",
];

// Statuses that block a slot only while their hold timer is still running.
export const HOLD_STATUSES = ["PENDING_BARBER", "PENDING_CUSTOMER"];

// A customer holds one booking or queue entry at a time. If the barber never
// completes a booking, the block lifts this long after the service ends.
export const ACTIVE_BOOKING_GRACE_MINUTES = 120;

// Statuses that count as the customer's one active booking.
export const CUSTOMER_ACTIVE_STATUSES = [
  ...HOLD_STATUSES,
  "PENDING_BARBER_APPROVAL",
  "PENDING_CUSTOMER_RESCHEDULE",
  "CONFIRMED",
  "IN_PROGRESS",
];

export const MAX_QUEUE_SIZE = 10;

export const isBlockingStatus = (
  statusName,
  holdExpiresAt,
  now = new Date(),
) => {
  if (BLOCKING_STATUSES.includes(statusName)) {
    return true;
  }

  return (
    HOLD_STATUSES.includes(statusName) &&
    Boolean(holdExpiresAt) &&
    new Date(holdExpiresAt) > now
  );
};

// The deposit taken when a booking is confirmed (30% of the total).
export const DEPOSIT_RATE = 0.3;

// Rounded to 2 decimals so 833 PKR gives 249.9, not 249.89999999999998.
export const calculateDeposit = (totalAmount) =>
  Math.round(totalAmount * DEPOSIT_RATE * 100) / 100;

// A barber may mark a customer as a no-show this long after the start time.
export const NO_SHOW_GRACE_MINUTES = 10;

// A confirmed visit nobody started or marked this long after its start time is
// closed by the server as a no-show (the deposit is kept, like a barber's no-show).
export const AUTO_NO_SHOW_AFTER_MINUTES = 180;
