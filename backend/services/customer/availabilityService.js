import mongoose from "mongoose";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as serviceRepository from "../../repository/serviceRepository.js";
import * as barberScheduleRepository from "../../repository/barberScheduleRepository.js";
import * as bookingRepository from "../../repository/bookingRepository.js";

const BUFFER_MINUTES = 15;
const SLOT_INTERVAL_MINUTES = 15;

const BLOCKING_STATUSES = [
  "CONFIRMED",
  "IN_PROGRESS",
  "COMPLETED",
  "PENDING_CUSTOMER_RESCHEDULE",
  "PENDING_BARBER_APPROVAL",
];

const HOLD_STATUSES = ["PENDING_BARBER", "PENDING_CUSTOMER"];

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

const isBookingBlocking = (booking, nowDate) => {
  const statusName = booking.statusId?.name;

  if (BLOCKING_STATUSES.includes(statusName)) {
    return true;
  }

  if (
    HOLD_STATUSES.includes(statusName) &&
    booking.holdExpiresAt &&
    new Date(booking.holdExpiresAt) > nowDate
  ) {
    return true;
  }

  return false;
};

export const getBarberAvailability = async (barberId, query = {}) => {
  const { date } = query;
  const serviceIds = normalizeServiceIds(query);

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

  const now = getKarachiNow();

  if (date < now.date) {
    throw createError("Cannot check availability for past dates");
  }

  const barber = await barberProfileRepository.findBarberProfile(barberId);

  if (!barber) {
    throw createError("Barber not found", 404);
  }

  const branchId = barber.currentBranchId;

  if (!branchId) {
    throw createError("Barber is not assigned to a salon", 400);
  }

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

  const totalBlockedDuration = serviceDurationMinutes + BUFFER_MINUTES;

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

  const rawBookings = await bookingRepository.findBookingsForDate(
    barber.userId,
    dateStart,
    dateEnd,
  );

  const nowDate = new Date();
  const activeBookings = rawBookings.filter((b) =>
    isBookingBlocking(b, nowDate),
  );

  // Build candidate start times: regular 15-min grid + exact end times of active bookings (e.g. 10:03)
  const candidateStarts = new Set();

  for (
    let start = workStart;
    start + totalBlockedDuration <= workEnd;
    start += SLOT_INTERVAL_MINUTES
  ) {
    candidateStarts.add(start);
  }

  for (const booking of activeBookings) {
    const bookingEnd = toMinutes(booking.endTime);
    if (
      bookingEnd >= workStart &&
      bookingEnd + totalBlockedDuration <= workEnd
    ) {
      candidateStarts.add(bookingEnd);
    }
  }

  const sortedStarts = Array.from(candidateStarts).sort((a, b) => a - b);
  const availableSlots = [];

  for (const start of sortedStarts) {
    const blockedEnd = start + totalBlockedDuration;
    const serviceEnd = start + serviceDurationMinutes;

    if (date === now.date && start <= now.minutes) {
      continue;
    }

    if (hasBreak && start < breakEnd && blockedEnd > breakStart) {
      continue;
    }

    const hasConflict = activeBookings.some((booking) => {
      const bookingStart = toMinutes(booking.startTime);
      const bookingEnd = toMinutes(booking.endTime);
      return start < bookingEnd && blockedEnd > bookingStart;
    });

    if (hasConflict) {
      continue;
    }

    availableSlots.push({
      startTime: toTime(start),
      endTime: toTime(serviceEnd),
      blockedUntil: toTime(blockedEnd),
    });
  }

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
    isAvailable: availableSlots.length > 0,
    totalAvailableSlots: availableSlots.length,
    availableSlots,
  };
};