import mongoose from "mongoose";
import { isBarberBranchPublic } from "./publicBranchGate.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as serviceRepository from "../../repository/serviceRepository.js";
import * as barberScheduleRepository from "../../repository/barberScheduleRepository.js";
import * as bookingRepository from "../../repository/bookingRepository.js";
import * as barberBreakRepository from "../../repository/barberBreakRepository.js";
import {
  isDateTooFar,
  isSalonClosedOn,
  loadSalonHours,
  salonRefusal,
} from "../booking/salonHoursService.js";
import {
  getBookingFlow,
  leaveWindowsOn,
  overlapsLeave,
} from "../booking/bookingFlowService.js";
import {
  BUFFER_MINUTES,
  SLOT_GRID_MINUTES,
  GAP_SNAP_THRESHOLD_MINUTES,
  MAX_CLOSING_OVERSHOOT_MINUTES,
  HOLD_STATUSES,
  isBlockingStatus,
} from "../../config/bookingRules.js";

const MINUTES_PER_DAY = 24 * 60;

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const toMinutes = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

const toTime = (minutes) => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;

  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
};

const getKarachiNow = () => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );

  return {
    date: `${values.year}-${values.month}-${values.day}`,
    minutes: Number(values.hour) * 60 + Number(values.minute),
  };
};

const getDayOfWeek = (dateString) => {
  const date = new Date(`${dateString}T00:00:00.000Z`);

  return [
    "SUNDAY",
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
  ][date.getUTCDay()];
};

const normalizeServiceIds = (query) => {
  if (Array.isArray(query.serviceIds)) {
    return query.serviceIds;
  }
  if (typeof query.serviceIds === "string" && query.serviceIds.trim()) {
    return query.serviceIds.split(",").map((id) => id.trim());
  }
  if (query.serviceId) {
    return [query.serviceId];
  }
  return [];
};

const assertValidIds = (barberId, serviceIds) => {
  if (!mongoose.isValidObjectId(barberId)) {
    throw createError("Invalid barber profile ID");
  }

  if (
    serviceIds.length === 0 ||
    new Set(serviceIds.map(String)).size !== serviceIds.length ||
    !serviceIds.every((id) => mongoose.isValidObjectId(id))
  ) {
    throw createError("Valid serviceId or serviceIds are required");
  }
};

// Validates a YYYY-MM-DD date that is not in the past (Asia/Karachi).
export const validateAvailabilityDate = (date) => {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw createError("Date must be in YYYY-MM-DD format");
  }

  const selectedDate = new Date(`${date}T00:00:00.000Z`);

  if (
    Number.isNaN(selectedDate.getTime()) ||
    selectedDate.toISOString().slice(0, 10) !== date
  ) {
    throw createError("Invalid date");
  }

  if (date < getKarachiNow().date) {
    throw createError("Cannot check availability for past dates");
  }

  return selectedDate;
};

// Loads everything that does not depend on the date (barber, services, duration).
// Load it once and reuse it for every day that is checked.
export const loadAvailabilityContext = async (barberId, serviceIds) => {
  assertValidIds(barberId, serviceIds);

  const barber = await barberProfileRepository.findBarberProfile(barberId);

  // Unapproved salons cannot be booked, so they have no availability.
  if (!barber || !(await isBarberBranchPublic(barber))) {
    throw createError("Barber not found", 404);
  }

  const branchId = barber.currentBranchId;

  if (!branchId) {
    throw createError("Barber is not assigned to a salon", 400);
  }

  const services = await serviceRepository.findServicesByIds(
    serviceIds,
    branchId,
  );

  if (services.length !== serviceIds.length) {
    throw createError("One or more services are invalid for this salon", 404);
  }

  const serviceDurationMinutes = services.reduce(
    (sum, s) => sum + s.durationMinutes,
    0,
  );

  if (!Number.isInteger(serviceDurationMinutes) || serviceDurationMinutes < 5) {
    throw createError("Invalid service duration", 500);
  }

  const { flow, offPeakDate, leaves } = await getBookingFlow(barber);

  return {
    barberId,
    barber,
    branchId,
    services,
    serviceDurationMinutes,
    totalBlockedDuration: serviceDurationMinutes + BUFFER_MINUTES,
    flow,
    offPeakDate,
    leaves,
    salon: await loadSalonHours(branchId),
  };
};

// Calculates the slots of one day from a context loaded by loadAvailabilityContext.
export const computeDayAvailability = async (context, date) => {
  const {
    barberId,
    barber,
    branchId,
    services,
    serviceDurationMinutes,
    totalBlockedDuration,
    flow,
    offPeakDate,
    leaves,
    salon,
  } = context;

  const selectedDate = new Date(`${date}T00:00:00.000Z`);
  const now = getKarachiNow();

  if (barber.isAvailable === false) {
    return {
      barberId,
      branchId,
      date,
      isAvailable: false,
      totalAvailableSlots: 0,
      availableSlots: [],
      message: "Barber is currently unavailable",
    };
  }

  if (barber.unavailableFrom && barber.unavailableTo) {
    const fromStr = new Date(barber.unavailableFrom).toISOString().slice(0, 10);
    const toStr = new Date(barber.unavailableTo).toISOString().slice(0, 10);

    if (date >= fromStr && date <= toStr) {
      return {
        barberId,
        branchId,
        date,
        isAvailable: false,
        unavailabilityReason:
          barber.unavailabilityReason || "Barber is unavailable on this date",
        unavailableFrom: fromStr,
        unavailableTo: toStr,
        totalAvailableSlots: 0,
        availableSlots: [],
        message:
          barber.unavailabilityReason || "Barber is unavailable on this date",
      };
    }
  }

  const tooFar = isDateTooFar(date);
  if (tooFar || isSalonClosedOn(salon, date)) {
    return {
      barberId,
      branchId,
      date,
      isAvailable: false,
      totalAvailableSlots: 0,
      availableSlots: [],
      message: tooFar
        ? "This date is too far ahead to book"
        : "The salon is closed on this day",
    };
  }

  // While the barber is off duty only the next duty day can be booked.
  const isOffPeak = flow === "OFF_PEAK";
  if (isOffPeak && date !== offPeakDate) {
    return {
      barberId,
      branchId,
      date,
      bookingFlow: flow,
      offPeakDate,
      isAvailable: false,
      totalAvailableSlots: 0,
      availableSlots: [],
      message: offPeakDate
        ? `Barber is off duty right now. You can only book for ${offPeakDate}.`
        : "Barber has no upcoming working day.",
    };
  }
  const leaveWindows = leaveWindowsOn(leaves, date);

  const dayOfWeek = getDayOfWeek(date);

  const schedule = await barberScheduleRepository.findScheduleByDay(
    barberId,
    dayOfWeek,
  );

  if (!schedule || !schedule.isWorkingDay) {
    return {
      barberId,
      branchId,
      date,
      dayOfWeek,
      isAvailable: false,
      totalAvailableSlots: 0,
      availableSlots: [],
      message: "Barber is not working on this day",
    };
  }

  const workStart = toMinutes(schedule.startTime);
  const workEnd = toMinutes(schedule.endTime);

  if (workEnd <= workStart) {
    throw createError("Invalid barber schedule", 500);
  }

  const hasBreak = Boolean(schedule.breakStart && schedule.breakEnd);
  const breakStart = hasBreak ? toMinutes(schedule.breakStart) : null;
  const breakEnd = hasBreak ? toMinutes(schedule.breakEnd) : null;

  if (
    hasBreak &&
    (breakStart >= breakEnd || breakStart < workStart || breakEnd > workEnd)
  ) {
    throw createError("Invalid barber break schedule", 500);
  }

  const dateStart = selectedDate;
  const dateEnd = new Date(selectedDate.getTime() + 24 * 60 * 60 * 1000);

  const ownBookings = await bookingRepository.findBookingsForDate(
    barber.userId,
    dateStart,
    dateEnd,
  );
  // A time the barber proposed to a customer stays held until they answer.
  const rescheduleHolds = await bookingRepository.findRescheduleHoldsOnDate({
    barberUserId: barber.userId,
    dateStart,
    dateEnd,
  });
  const rawBookings = [...ownBookings, ...rescheduleHolds];

  const rawBreaks = await barberBreakRepository.findBreaksByDate(
    barber._id,
    date,
  );

  const nowDate = new Date();
  const activeBookings = rawBookings.filter((b) =>
    isBlockingStatus(b.statusId?.name, b.holdExpiresAt, nowDate),
  );

  // Candidate start times: the regular grid from opening time...
  const candidateStarts = new Set();

  for (let start = workStart; start < workEnd; start += SLOT_GRID_MINUTES) {
    candidateStarts.add(start);
  }

  // ...plus the exact end of a booking or break, but only when waiting for the
  // next grid slot would waste more than GAP_SNAP_THRESHOLD_MINUTES.
  const addGapStart = (endMinutes) => {
    if (endMinutes <= workStart || endMinutes >= workEnd) {
      return;
    }

    const offsetFromGrid = (endMinutes - workStart) % SLOT_GRID_MINUTES;

    if (offsetFromGrid === 0) {
      return;
    }

    const minutesToNextGridSlot = SLOT_GRID_MINUTES - offsetFromGrid;

    if (minutesToNextGridSlot > GAP_SNAP_THRESHOLD_MINUTES) {
      candidateStarts.add(endMinutes);
    }
  };

  for (const booking of activeBookings) {
    addGapStart(toMinutes(booking.endTime));
  }

  if (hasBreak) {
    addGapStart(breakEnd);
  }

  for (const brk of rawBreaks) {
    addGapStart(toMinutes(brk.endTime));
  }

  for (const leave of leaveWindows) {
    addGapStart(leave.end);
  }

  const sortedStarts = Array.from(candidateStarts).sort((a, b) => a - b);
  const availableSlots = [];

  for (const start of sortedStarts) {
    const blockedEnd = start + totalBlockedDuration;
    const serviceEnd = start + serviceDurationMinutes;

    if (date === now.date && start <= now.minutes) {
      continue;
    }

    if (overlapsLeave(leaveWindows, start, serviceEnd)) {
      continue;
    }

    if (salonRefusal(salon, date, start, serviceEnd)) {
      continue;
    }

    // Off-peak: the barber needs time to answer before the appointment.
    if (
      isOffPeak &&
      new Date(`${date}T${toTime(start)}:00+05:00`).getTime() - Date.now() <=
        60 * 60 * 1000
    ) {
      continue;
    }

    // A slot may run past closing time, but only up to the allowed overshoot,
    // and never past midnight (a booking cannot span two days).
    if (
      serviceEnd - workEnd > MAX_CLOSING_OVERSHOOT_MINUTES ||
      blockedEnd > MINUTES_PER_DAY
    ) {
      continue;
    }

    if (hasBreak && start < breakEnd && blockedEnd > breakStart) {
      continue;
    }

    const conflicting = activeBookings.filter((booking) => {
      const bookingStart = toMinutes(booking.startTime);
      const bookingEnd = toMinutes(booking.endTime);
      return start < bookingEnd && blockedEnd > bookingStart;
    });

    // A request still in progress can be queued for; anything else is taken.
    // Off-peak bookings are paid up front and have no queue.
    const inProgress =
      conflicting.length > 0 &&
      !isOffPeak &&
      conflicting.every((b) => HOLD_STATUSES.includes(b.statusId?.name));

    if (conflicting.length > 0 && !inProgress) {
      continue;
    }

    // A barber's break blocks the service itself; only the cleanup buffer may
    // run into it. The slot is still listed, flagged with the reason.
    const brk = rawBreaks.find(
      (b) => start < toMinutes(b.endTime) && serviceEnd > toMinutes(b.startTime),
    );

    if (inProgress && brk) continue;

    availableSlots.push({
      startTime: toTime(start),
      endTime: toTime(serviceEnd),
      blockedUntil: toTime(blockedEnd),
      endsAfterClosing: serviceEnd > workEnd,
      isAvailable: !brk && !inProgress,
      ...(inProgress && {
        unavailableReason: "SLOT_IN_PROGRESS",
        canJoinQueue: true,
        message: "This slot is already in progress. You can join the queue.",
      }),
      ...(brk && {
        unavailableReason: "BARBER_ON_BREAK",
        message:
          start >= toMinutes(brk.startTime)
            ? `Barber is on break (${brk.reason}) until ${brk.endTime}.`
            : `Your service takes ${serviceDurationMinutes} min and the barber's break starts at ${brk.startTime}. Reduce services or pick another slot.`,
        break: {
          startTime: brk.startTime,
          endTime: brk.endTime,
          reason: brk.reason,
        },
      }),
    });
  }

  const bookableCount = availableSlots.filter((slot) => slot.isAvailable).length;

  // Periods the barber is away, so the app can show "On break (reason)".
  const blockedPeriods = [
    ...(hasBreak
      ? [
          {
            type: "BREAK",
            kind: "SCHEDULED",
            startTime: schedule.breakStart,
            endTime: schedule.breakEnd,
            reason: "Scheduled break",
          },
        ]
      : []),
    ...rawBreaks.map((brk) => ({
      type: "BREAK",
      kind: "BARBER_BREAK",
      startTime: brk.startTime,
      endTime: brk.endTime,
      reason: brk.reason,
    })),
  ].sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));

  return {
    barberId,
    branchId,
    services: services.map((s) => ({
      serviceId: s._id,
      name: s.name,
      durationMinutes: s.durationMinutes,
    })),
    date,
    dayOfWeek,
    bookingFlow: flow,
    offPeakDate,
    serviceDurationMinutes,
    bufferMinutes: BUFFER_MINUTES,
    blockedDurationMinutes: totalBlockedDuration,
    workingHours: {
      startTime: schedule.startTime,
      endTime: schedule.endTime,
    },
    break: hasBreak
      ? {
          startTime: schedule.breakStart,
          endTime: schedule.breakEnd,
        }
      : null,
    isAvailable: bookableCount > 0,
    totalAvailableSlots: bookableCount,
    availableSlots,
    blockedPeriods,
  };
};

export const getBarberAvailability = async (barberId, query = {}) => {
  const { date } = query;
  const serviceIds = normalizeServiceIds(query);

  assertValidIds(barberId, serviceIds);
  validateAvailabilityDate(date);

  const context = await loadAvailabilityContext(barberId, serviceIds);

  return computeDayAvailability(context, date);
};
