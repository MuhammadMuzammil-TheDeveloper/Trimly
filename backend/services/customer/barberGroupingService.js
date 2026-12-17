import { findActiveBreaksForProfiles } from "../../repository/barberBreakRepository.js";
import { findLeavesForProfilesOnDate } from "../../repository/barberLeaveRepository.js";
import {
  getBookingFlow,
  getKarachiNow,
  leaveWindowsOn,
} from "../booking/bookingFlowService.js";

// Splits ranked barber recommendations into what the customer can act on now:
// available, on a break right now, or on leave. Ranking is not changed; each
// group keeps the order it was given.

export const BARBER_STATUS = Object.freeze({
  AVAILABLE: "AVAILABLE",
  ON_BREAK: "ON_BREAK",
  ON_LEAVE: "ON_LEAVE",
});

const toDateString = (value) => new Date(value).toISOString().slice(0, 10);

const toTime = (minutes) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

const isOwnerUnavailable = (barber, date) =>
  Boolean(
    barber.unavailableFrom &&
      barber.unavailableTo &&
      date >= toDateString(barber.unavailableFrom) &&
      date <= toDateString(barber.unavailableTo),
  );

// Minute at which the leave running now is over (back-to-back windows are
// joined), or null when no leave is running.
const leaveEndsAt = (windows, minutes) => {
  let end = minutes;
  for (const w of [...windows].sort((a, b) => a.start - b.start)) {
    if (w.start <= end && w.end > end) end = w.end;
  }
  return end > minutes ? end : null;
};

const statusOf = (barber, now, leaves, runningBreak) => {
  if (barber.isAvailable === false) return { status: BARBER_STATUS.ON_LEAVE };

  const leaveEnd = leaveEndsAt(leaveWindowsOn(leaves, now.date), now.minutes);
  if (leaveEnd !== null || isOwnerUnavailable(barber, now.date)) {
    return { status: BARBER_STATUS.ON_LEAVE, leaveEnd };
  }

  if (runningBreak) {
    return { status: BARBER_STATUS.ON_BREAK, runningBreak };
  }

  return { status: BARBER_STATUS.AVAILABLE };
};

// What the app needs to draw the card. Booking dates are only worked out for the
// barbers that are actually returned.
const describe = async (barber, state, now) => {
  const { status, runningBreak, leaveEnd } = state;

  if (status === BARBER_STATUS.ON_BREAK) {
    return {
      status,
      isBookable: false,
      backOn: now.date,
      backAt: runningBreak.endTime,
      reason: runningBreak.reason,
    };
  }

  // Marked unavailable by the salon: there is no known return date.
  if (barber.isAvailable === false) {
    return { status, isBookable: false, backOn: null, backAt: null };
  }

  const { flow, offPeakDate } = await getBookingFlow(barber);

  if (status === BARBER_STATUS.AVAILABLE) {
    return { status, isBookable: true, bookingFlow: flow, offPeakDate };
  }

  const backLaterToday = offPeakDate === now.date && Boolean(leaveEnd);

  return {
    status,
    isBookable: offPeakDate !== null,
    backOn: offPeakDate,
    backAt: backLaterToday ? toTime(leaveEnd) : null,
    bookingFlow: flow,
    offPeakDate,
  };
};

// ranked: recommendation items, best first. profiles: the barber profiles they
// were built from. The limit applies to each group, so a favourite barber on
// leave is never pushed out by available ones.
export const groupByAvailability = async (ranked, profiles, limit) => {
  const now = getKarachiNow();
  const profileIds = profiles.map((p) => p._id);

  const [breaks, leaves] = await Promise.all([
    findActiveBreaksForProfiles(profileIds, now.date, now.time),
    findLeavesForProfilesOnDate(profileIds, now.date),
  ]);

  const profileById = new Map(profiles.map((p) => [String(p._id), p]));
  const breakByProfile = new Map(
    breaks.map((brk) => [String(brk.barberProfileId), brk]),
  );
  const leavesByProfile = new Map();
  for (const leave of leaves) {
    const key = String(leave.barberProfileId);
    leavesByProfile.set(key, [...(leavesByProfile.get(key) || []), leave]);
  }

  const picked = {
    [BARBER_STATUS.AVAILABLE]: [],
    [BARBER_STATUS.ON_BREAK]: [],
    [BARBER_STATUS.ON_LEAVE]: [],
  };

  for (const item of ranked) {
    const key = String(item.barberId);
    const barber = profileById.get(key);
    const state = statusOf(
      barber,
      now,
      leavesByProfile.get(key) || [],
      breakByProfile.get(key),
    );
    if (picked[state.status].length < limit) {
      picked[state.status].push({ item, barber, state });
    }
  }

  const build = (entries) =>
    Promise.all(
      entries.map(async ({ item, barber, state }) => ({
        ...item,
        availability: await describe(barber, state, now),
      })),
    );

  const [available, onBreak, onLeave] = await Promise.all([
    build(picked[BARBER_STATUS.AVAILABLE]),
    build(picked[BARBER_STATUS.ON_BREAK]),
    build(picked[BARBER_STATUS.ON_LEAVE]),
  ]);

  return { available, onBreak, onLeave };
};
