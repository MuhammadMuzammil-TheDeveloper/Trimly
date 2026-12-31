import * as barberScheduleRepository from "../../repository/barberScheduleRepository.js";
import * as barberLeaveRepository from "../../repository/barberLeaveRepository.js";
import { isSalonClosedOn, loadSalonHours } from "./salonHoursService.js";

// Decides how a booking made right now is handled, from the barber's situation:
// TIMER    the barber is on duty and can answer within minutes.
// OFF_PEAK the barber is off duty or on temporary leave: the deposit is paid
//          first and only the next duty day can be booked.

const DAYS_OF_WEEK = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];
const SEARCH_DAYS = 31;

const toMinutes = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

export const getKarachiNow = (now = new Date()) => {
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

const toDateString = (value) => new Date(value).toISOString().slice(0, 10);

const addDays = (dateString, days) => {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return toDateString(date);
};

// Temporary leave windows of one date, in minutes. No times means the whole day.
export const leaveWindowsOn = (leaves, date) =>
  leaves
    .filter((leave) => toDateString(leave.leaveDate) === date)
    .map((leave) => ({
      start: leave.startTime ? toMinutes(leave.startTime) : 0,
      end: leave.endTime ? toMinutes(leave.endTime) : 24 * 60,
    }));

export const overlapsLeave = (windows, start, end) =>
  windows.some((w) => start < w.end && end > w.start);

const isOwnerUnavailable = (barber, date) =>
  Boolean(
    barber.unavailableFrom &&
      barber.unavailableTo &&
      date >= toDateString(barber.unavailableFrom) &&
      date <= toDateString(barber.unavailableTo),
  );

// True when some part of [from, to) is not covered by leave.
const hasFreeTime = (windows, from, to) => {
  let cursor = from;
  for (const w of [...windows].sort((a, b) => a.start - b.start)) {
    if (w.start > cursor) break;
    cursor = Math.max(cursor, w.end);
  }
  return cursor < to;
};

export const getBookingFlow = async (barber) => {
  const now = getKarachiNow();
  const leaves = await barberLeaveRepository.findLeavesByProfileId(barber._id);
  const salon = await loadSalonHours(barber.currentBranchId);

  for (let offset = 0; offset < SEARCH_DAYS; offset += 1) {
    const date = addDays(now.date, offset);
    const schedule = await barberScheduleRepository.findScheduleByDay(
      barber._id,
      DAYS_OF_WEEK[new Date(`${date}T00:00:00.000Z`).getUTCDay()],
    );
    const works =
      schedule &&
      schedule.isWorkingDay !== false &&
      !isOwnerUnavailable(barber, date) &&
      // A salon that is switched off is refused elsewhere; only its closed
      // weekdays move the next duty day.
      !(salon?.isOpen !== false && isSalonClosedOn(salon, date));

    if (offset === 0 && works) {
      const onDutyNow =
        now.minutes >= toMinutes(schedule.startTime) &&
        now.minutes < toMinutes(schedule.endTime) &&
        !overlapsLeave(leaveWindowsOn(leaves, date), now.minutes, now.minutes + 1);
      if (onDutyNow) return { flow: "TIMER", offPeakDate: null, leaves };
    }

    if (works) {
      const from =
        offset === 0
          ? Math.max(now.minutes, toMinutes(schedule.startTime))
          : toMinutes(schedule.startTime);
      if (
        hasFreeTime(leaveWindowsOn(leaves, date), from, toMinutes(schedule.endTime))
      ) {
        return { flow: "OFF_PEAK", offPeakDate: date, leaves };
      }
    }
  }

  return { flow: "OFF_PEAK", offPeakDate: null, leaves };
};
