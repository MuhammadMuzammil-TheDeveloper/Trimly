import * as barberBreakRepository from "../../repository/barberBreakRepository.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as bookingRepository from "../../repository/bookingRepository.js";
import * as notificationRepository from "../../repository/notificationRepository.js";
import { processDueNotifications } from "../notification/notificationService.js";
import * as branchRepository from "../../repository/branchRepository.js";
import * as barberScheduleRepository from "../../repository/barberScheduleRepository.js";
import * as barberLeaveRepository from "../../repository/barberLeaveRepository.js";
import { getIO } from "../../config/socket.js";
import { isBlockingStatus } from "../../config/bookingRules.js";

const MAX_BREAK_MINUTES = 60;
const DEFAULT_MIN_BREAK_MINUTES = 15;
const DEFAULT_DAILY_BREAK_MINUTES = 60;

const createError = (code, details) => {
  const error = new Error(code);
  if (details) error.details = details;
  return error;
};

const toMinutes = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

const toTime = (minutes) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

const getKarachiNow = (now = new Date()) => {
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Karachi",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);

  return { date, time, minutes: toMinutes(time) };
};

const DAYS_OF_WEEK = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

const overlaps = (startA, endA, startB, endB) => startA < endB && endA > startB;

// End of the actual service, without the cleanup buffer: a break may start the
// moment the service ends.
const serviceEndMinutes = (booking) => {
  const storedEnd = toMinutes(booking.endTime);
  const duration = (booking.services ?? []).reduce(
    (sum, s) => sum + (s.durationMinutes || 0),
    0,
  );
  return duration
    ? Math.min(storedEnd, toMinutes(booking.startTime) + duration)
    : storedEnd;
};

// A break must fall on a working day, inside duty hours and outside any leave.
const assertBarberOnDuty = async (profile, date, start, end) => {
  const from = profile.unavailableFrom?.toISOString().slice(0, 10);
  const to = profile.unavailableTo?.toISOString().slice(0, 10);
  if (profile.isAvailable === false || (from && to && date >= from && date <= to)) {
    throw createError("BARBER_UNAVAILABLE");
  }

  const dayOfWeek = DAYS_OF_WEEK[new Date(`${date}T00:00:00.000Z`).getUTCDay()];
  const schedule = await barberScheduleRepository.findScheduleByDay(
    profile._id,
    dayOfWeek,
  );
  if (!schedule || schedule.isWorkingDay === false) {
    throw createError("NOT_WORKING_TODAY");
  }
  if (start < toMinutes(schedule.startTime) || end > toMinutes(schedule.endTime)) {
    throw createError("OUTSIDE_WORKING_HOURS", {
      startTime: schedule.startTime,
      endTime: schedule.endTime,
    });
  }

  const leaves = await barberLeaveRepository.findLeavesByProfileId(profile._id);
  const onLeave = leaves.some(
    (l) =>
      new Date(l.leaveDate).toISOString().slice(0, 10) === date &&
      overlaps(start, end, toMinutes(l.startTime), toMinutes(l.endTime)),
  );
  if (onLeave) throw createError("BARBER_UNAVAILABLE");
};

// The salon's policy wins over the barber's own daily limit.
const getBreakRules = async (profile) => {
  const branchId = profile.currentBranchId?._id ?? profile.currentBranchId;
  const policy = branchId
    ? await branchRepository.findBranchBreakPolicy(branchId)
    : null;

  return {
    branchId,
    minDuration: policy?.minBreakDuration ?? DEFAULT_MIN_BREAK_MINUTES,
    dailyBudget:
      policy?.maxBreakMinutesPerDay ??
      profile.dailyBreakMinutes ??
      DEFAULT_DAILY_BREAK_MINUTES,
  };
};

// Tells open customer screens that a barber went on / came back from a break.
// A socket problem must never make the break itself fail.
const broadcastBreakEvent = (event, payload) => {
  try {
    getIO().emit(event, payload);
  } catch (error) {
    console.error(`Break socket error (${event}):`, error.message);
  }
};

export const takeBreak = async (barberUserId, payload) => {
  const profile =
    await barberProfileRepository.findProfileByUserId(barberUserId);
  if (!profile) throw createError("PROFILE_NOT_FOUND");

  const { durationMinutes, reason, startTime } = payload;

  const { branchId, minDuration, dailyBudget } = await getBreakRules(profile);

  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < minDuration ||
    durationMinutes > MAX_BREAK_MINUTES
  ) {
    throw createError("INVALID_DURATION", {
      min: minDuration,
      max: MAX_BREAK_MINUTES,
    });
  }

  const now = new Date();
  const karachi = getKarachiNow(now);

  // No startTime means "from now"; otherwise a later time of today.
  const start = startTime ? toMinutes(startTime) : karachi.minutes;
  if (start < karachi.minutes) throw createError("BREAK_IN_PAST");
  const startsNow = start === karachi.minutes;

  // 1. Today's breaks total. Upcoming breaks are included, so their minutes are
  //    reserved as soon as they are booked.
  const todayBreaks = await barberBreakRepository.findBreaksByDate(
    profile._id,
    karachi.date,
  );
  const usedMinutes = todayBreaks.reduce(
    (sum, b) => sum + b.durationMinutes,
    0,
  );

  if (usedMinutes + durationMinutes > dailyBudget) {
    throw createError("BREAK_LIMIT_EXCEEDED", {
      used: usedMinutes,
      limit: dailyBudget,
    });
  }

  // 2. Calculate end time
  const endMinutes = start + durationMinutes;
  if (endMinutes >= 24 * 60) throw createError("BREAK_PAST_MIDNIGHT");
  const endTime = toTime(endMinutes);

  // 3. No two breaks at the same time.
  const clash = todayBreaks.find((b) =>
    overlaps(start, endMinutes, toMinutes(b.startTime), toMinutes(b.endTime)),
  );
  if (clash) {
    const runningNow =
      startsNow && clash.startTime <= karachi.time && clash.endTime > karachi.time;
    throw createError(runningNow ? "ALREADY_ON_BREAK" : "BREAK_OVERLAP", {
      startTime: clash.startTime,
      endTime: clash.endTime,
    });
  }

  await assertBarberOnDuty(profile, karachi.date, start, endMinutes);

  // 4. A break cannot cover a booked service (confirmed, or a request waiting
  //    for an answer). A break from "now" also needs every started or overdue
  //    booking to be completed (or marked no-show) first.
  const dateStart = new Date(`${karachi.date}T00:00:00.000Z`);
  const dateEnd = new Date(dateStart.getTime() + 24 * 60 * 60 * 1000);
  const todaysBookings = await bookingRepository.findBookingsForDate(
    barberUserId,
    dateStart,
    dateEnd,
  );

  const openBookings = todaysBookings
    .filter((b) => b.statusId?.name !== "COMPLETED")
    .filter((b) => isBlockingStatus(b.statusId?.name, b.holdExpiresAt, now))
    .sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));

  const unfinished = startsNow
    ? openBookings.find(
        (b) =>
          b.statusId.name === "IN_PROGRESS" ||
          toMinutes(b.startTime) <= karachi.minutes &&
            (b.statusId.name === "CONFIRMED" ||
              serviceEndMinutes(b) > karachi.minutes),
      )
    : null;
  if (unfinished) {
    throw createError("ACTIVE_BOOKING_EXISTS", {
      startTime: unfinished.startTime,
      endTime: unfinished.endTime,
    });
  }

  const conflict = openBookings.find((b) =>
    overlaps(start, endMinutes, toMinutes(b.startTime), serviceEndMinutes(b)),
  );
  if (conflict) {
    throw createError("BREAK_CONFLICTS_WITH_BOOKING", {
      startTime: conflict.startTime,
      endTime: conflict.endTime,
    });
  }

  // 5. Save break
  const newBreak = await barberBreakRepository.createBreakRecord({
    barberProfileId: profile._id,
    breakDate: dateStart,
    startTime: toTime(start),
    endTime,
    durationMinutes,
    reason,
  });

  broadcastBreakEvent("barber:break-started", {
    breakId: String(newBreak._id),
    barberProfileId: String(profile._id),
    barberUserId: String(barberUserId),
    branchId: branchId ? String(branchId) : null,
    startTime: newBreak.startTime,
    endTime: newBreak.endTime,
    reason: newBreak.reason,
  });

  return {
    _id: newBreak._id,
    startTime: newBreak.startTime,
    endTime: newBreak.endTime,
    durationMinutes: newBreak.durationMinutes,
    reason: newBreak.reason,
    message: startsNow
      ? `Break started. You are on break until ${endTime}.`
      : `Break booked from ${toTime(start)} to ${endTime}.`,
  };
};

export const getActiveBreak = async (barberUserId) => {
  const profile = await barberProfileRepository.findProfileByUserId(barberUserId);
  if (!profile) throw createError("PROFILE_NOT_FOUND");

  const karachi = getKarachiNow();

  const breaks = await barberBreakRepository.findBreaksByDate(profile._id, karachi.date);
  const active = breaks.find((b) => b.startTime <= karachi.time && b.endTime > karachi.time);

  return active
    ? { _id: active._id, startTime: active.startTime, endTime: active.endTime, durationMinutes: active.durationMinutes, reason: active.reason }
    : null;
};

// The barber is back early: shorten the running break to "now".
export const endBreak = async (barberUserId) => {
  const profile =
    await barberProfileRepository.findProfileByUserId(barberUserId);
  if (!profile) throw createError("PROFILE_NOT_FOUND");

  const karachi = getKarachiNow();
  const breaks = await barberBreakRepository.findBreaksByDate(
    profile._id,
    karachi.date,
  );
  const active = breaks.find(
    (b) => b.startTime <= karachi.time && b.endTime > karachi.time,
  );
  if (!active) throw createError("NO_ACTIVE_BREAK");

  const usedMinutes = karachi.minutes - toMinutes(active.startTime);

  // Ended in the same minute it started: nothing was used, drop the record
  // so it does not count against the daily limit.
  if (usedMinutes <= 0) {
    await barberBreakRepository.softDeleteBreak(active._id);
  } else {
    await barberBreakRepository.endBreakEarly(
      active._id,
      karachi.time,
      usedMinutes,
    );
  }

  // Customers who asked to be told get the reminder right away.
  try {
    await notificationRepository.releaseBreakReminders(active._id);
    await processDueNotifications();
  } catch (error) {
    console.error("Break reminder error:", error.message);
  }

  const branchId = profile.currentBranchId?._id ?? profile.currentBranchId;

  broadcastBreakEvent("barber:break-ended", {
    breakId: String(active._id),
    barberProfileId: String(profile._id),
    barberUserId: String(barberUserId),
    branchId: branchId ? String(branchId) : null,
  });

  return {
    _id: active._id,
    endedAt: karachi.time,
    usedMinutes: Math.max(usedMinutes, 0),
    message: "Break ended. You are available again.",
  };
};

// Today's breaks (running, upcoming and finished) with the daily limit usage.
export const getTodayBreaks = async (barberUserId) => {
  const profile =
    await barberProfileRepository.findProfileByUserId(barberUserId);
  if (!profile) throw createError("PROFILE_NOT_FOUND");

  const karachi = getKarachiNow();
  const breaks = await barberBreakRepository.findBreaksByDate(
    profile._id,
    karachi.date,
  );
  const { dailyBudget } = await getBreakRules(profile);

  return {
    limitMinutes: dailyBudget,
    usedMinutes: breaks.reduce((sum, b) => sum + b.durationMinutes, 0),
    breaks: breaks
      .sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime))
      .map((b) => ({
        _id: b._id,
        startTime: b.startTime,
        endTime: b.endTime,
        durationMinutes: b.durationMinutes,
        reason: b.reason,
        status:
          b.endTime <= karachi.time
            ? "ENDED"
            : b.startTime <= karachi.time
              ? "ACTIVE"
              : "UPCOMING",
      })),
  };
};

// Cancels an upcoming break (all its minutes are returned). Cancelling the
// running break is the same as ending it early.
export const cancelBreak = async (barberUserId, breakId) => {
  const profile =
    await barberProfileRepository.findProfileByUserId(barberUserId);
  if (!profile) throw createError("PROFILE_NOT_FOUND");

  const karachi = getKarachiNow();
  const breaks = await barberBreakRepository.findBreaksByDate(
    profile._id,
    karachi.date,
  );
  const found = breaks.find((b) => String(b._id) === String(breakId));
  if (!found) throw createError("BREAK_NOT_FOUND");
  if (found.endTime <= karachi.time) throw createError("BREAK_ALREADY_ENDED");
  if (found.startTime <= karachi.time) return endBreak(barberUserId);

  await barberBreakRepository.softDeleteBreak(found._id);

  const branchId = profile.currentBranchId?._id ?? profile.currentBranchId;
  broadcastBreakEvent("barber:break-ended", {
    breakId: String(found._id),
    barberProfileId: String(profile._id),
    barberUserId: String(barberUserId),
    branchId: branchId ? String(branchId) : null,
  });

  return { _id: found._id, message: "Break cancelled." };
};
