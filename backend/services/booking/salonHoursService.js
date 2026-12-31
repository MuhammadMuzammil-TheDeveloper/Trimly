import * as branchRepository from "../../repository/branchRepository.js";
import {
  MAX_ADVANCE_BOOKING_DAYS,
  MAX_CLOSING_OVERSHOOT_MINUTES,
} from "../../config/bookingRules.js";

// The salon's own rules for a booking, on top of the barber's schedule.

const DAYS_OF_WEEK = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

const toMinutes = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

export const isDateTooFar = (date, now = new Date()) => {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
  }).format(now);
  const last = new Date(`${today}T00:00:00.000Z`);
  last.setUTCDate(last.getUTCDate() + MAX_ADVANCE_BOOKING_DAYS);
  return date > last.toISOString().slice(0, 10);
};

export const loadSalonHours = (branch) =>
  branchRepository.findBranchHours(branch?._id ?? branch);

const entryFor = (salon, date) =>
  salon?.openingHours?.find(
    (entry) =>
      entry.dayOfWeek ===
      DAYS_OF_WEEK[new Date(`${date}T00:00:00.000Z`).getUTCDay()],
  );

// A salon that never saved opening hours is not restricted by them.
export const isSalonClosedOn = (salon, date) =>
  salon?.isOpen === false || Boolean(entryFor(salon, date)?.isClosed);

// Returns the refusal code for a service from start to serviceEnd (minutes of
// the day), or null when the salon can take it. Running past closing time is
// allowed by the same margin as for a barber's shift.
export const salonRefusal = (salon, date, start, serviceEnd) => {
  if (isSalonClosedOn(salon, date)) return "SALON_CLOSED";

  const entry = entryFor(salon, date);
  if (!entry?.openTime || !entry?.closeTime) return null;

  const opens = toMinutes(entry.openTime);
  let closes = toMinutes(entry.closeTime);
  if (closes <= opens) {
    // Open past midnight: the early hours belong to the night before.
    if (start < closes) return null;
    closes += 24 * 60;
  }

  return start < opens ||
    start >= closes ||
    serviceEnd - closes > MAX_CLOSING_OVERSHOOT_MINUTES
    ? "OUTSIDE_SALON_HOURS"
    : null;
};
