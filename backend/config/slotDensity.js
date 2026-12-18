// Smart slot suggestions (P4-37): how booking history is read.

// Bookings that show a time was really taken.
export const DENSITY_BOOKING_STATUSES = Object.freeze([
  "COMPLETED",
  "CONFIRMED",
  "IN_PROGRESS",
]);

export const LOOKBACK_WEEKS = 8; // older bookings are ignored
export const MIN_HISTORY_WEEKS = 4; // less than this is not enough to judge

// Share of past weeks in which the barber was booked at that time.
export const LOW_BELOW = 0.34;
export const HIGH_FROM = 0.67;

export const DENSITY_STRATEGY = Object.freeze({
  HISTORY: "BOOKING_DENSITY",
  NO_HISTORY: "NOT_ENOUGH_HISTORY",
});
