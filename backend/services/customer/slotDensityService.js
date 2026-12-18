import { findStatusesByNameArray } from "../../repository/statusRepository.js";
import { findBarberBookingHistory } from "../../repository/bookingRepository.js";
import {
  DENSITY_BOOKING_STATUSES,
  LOOKBACK_WEEKS,
  MIN_HISTORY_WEEKS,
  LOW_BELOW,
  HIGH_FROM,
} from "../../config/slotDensity.js";

const DAY_MS = 24 * 60 * 60 * 1000;

const toMinutes = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

// Today in Pakistan, as the UTC-midnight value bookingDate uses.
export const karachiToday = (now = new Date()) =>
  new Date(
    `${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(now)}T00:00:00.000Z`,
  );

export const levelOf = (share) => {
  if (share < LOW_BELOW) return "LOW";
  return share < HIGH_FROM ? "MEDIUM" : "HIGH";
};

// Loads the past bookings of one barber and describes how much they cover.
export const loadBarberHistory = async (barberUserId, now = new Date()) => {
  const today = karachiToday(now);
  const from = new Date(today.getTime() - LOOKBACK_WEEKS * 7 * DAY_MS);
  const statuses = await findStatusesByNameArray(
    DENSITY_BOOKING_STATUSES,
    "BOOKING",
  );
  const bookings = await findBarberBookingHistory(
    barberUserId,
    from,
    today,
    statuses.map((s) => s._id),
  );

  const oldest = bookings.reduce(
    (min, b) => Math.min(min, b.bookingDate.getTime()),
    today.getTime(),
  );
  const weeks = Math.floor((today.getTime() - oldest) / (7 * DAY_MS));

  return {
    bookings,
    weeksOfData: Math.min(weeks, LOOKBACK_WEEKS),
    totalBookings: bookings.length,
    hasEnoughData: weeks >= MIN_HISTORY_WEEKS,
    today,
  };
};

// For one slot on one date: in what share of past same weekdays was the
// barber already booked during this time?
export const slotDensity = (history, date, slot) => {
  const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  const start = toMinutes(slot.startTime);
  const end = toMinutes(slot.endTime);
  const windowStart =
    history.today.getTime() - history.weeksOfData * 7 * DAY_MS;

  const busyDates = new Set();
  for (const booking of history.bookings) {
    const time = booking.bookingDate.getTime();
    if (time < windowStart || booking.bookingDate.getUTCDay() !== weekday) continue;
    if (toMinutes(booking.startTime) < end && toMinutes(booking.endTime) > start) {
      busyDates.add(time);
    }
  }

  const share = history.weeksOfData
    ? Math.min(1, busyDates.size / history.weeksOfData)
    : 0;

  return {
    busyWeeks: busyDates.size,
    weeksChecked: history.weeksOfData,
    share: Math.round(share * 100) / 100,
    level: levelOf(share),
  };
};
