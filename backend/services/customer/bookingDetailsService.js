import mongoose from "mongoose";
import { assertBranchIsPublic } from "./publicBranchGate.js";

import { findBarbersByBranchId } from "../../repository/barberProfileRepository.js";
import { findActiveBreaksForProfiles } from "../../repository/barberBreakRepository.js";

import {
  loadAvailabilityContext,
  computeDayAvailability,
  validateAvailabilityDate,
} from "./availabilityService.js";

const TIME_ZONE = "Asia/Karachi";

// Days checked at the same time by available-dates (keeps database load bounded).
const DATE_BATCH_SIZE = 10;

const fail = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  throw error;
};

const isValidId = (id) => mongoose.isObjectIdOrHexString(id);

const getToday = () => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const get = (type) => parts.find((part) => part.type === type).value;

  return `${get("year")}-${get("month")}-${get("day")}`;
};

const addDays = (dateString, count) => {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
};

// Accepts an array, a comma-separated string, or a mix. Duplicates and empty
// entries are ignored.
const parseServiceIds = (value) => {
  const ids = (Array.isArray(value) ? value : [value])
    .flatMap((item) => String(item || "").split(","))
    .map((id) => id.trim())
    .filter(Boolean);

  const uniqueIds = [...new Set(ids)];

  if (!uniqueIds.length) {
    fail("serviceIds is required");
  }

  if (!uniqueIds.every(isValidId)) {
    fail("Invalid serviceIds");
  }

  return uniqueIds;
};

// API 1
export const fetchSalonBarbers = async (branchId) => {
  if (!isValidId(branchId)) {
    fail("Invalid branch ID");
  }

  await assertBranchIsPublic(branchId);

  const barbers = await findBarbersByBranchId(branchId);

  if (barbers.length === 0) {
    return barbers;
  }

  // Tell the app which barbers are on a break right now (one query for all).
  const now = new Date();
  const currentTime = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);

  const activeBreaks = await findActiveBreaksForProfiles(
    barbers.map((barber) => barber._id),
    getToday(),
    currentTime,
  );
  const breakByBarber = new Map(
    activeBreaks.map((brk) => [String(brk.barberProfileId), brk]),
  );

  return barbers.map((barber) => {
    const activeBreak = breakByBarber.get(String(barber._id));

    return {
      ...barber.toJSON(),
      currentBreak: activeBreak
        ? {
            startTime: activeBreak.startTime,
            endTime: activeBreak.endTime,
            reason: activeBreak.reason,
          }
        : null,
    };
  });
};

// API 2: dates that have at least one free slot.
// Slot rules live in availabilityService; this only loops over the days.
export const fetchAvailableDates = async (barberId, serviceIds, days = 30) => {
  const count = Number(days);

  if (!Number.isInteger(count) || count < 1 || count > 90) {
    fail("days must be between 1 and 90");
  }

  const ids = parseServiceIds(serviceIds);

  // Barber and services are the same for every day, so load them once.
  const context = await loadAvailabilityContext(barberId, ids);

  const today = getToday();
  const dates = Array.from({ length: count }, (_, index) =>
    addDays(today, index),
  );

  const availableDates = [];

  for (let i = 0; i < dates.length; i += DATE_BATCH_SIZE) {
    const batch = dates.slice(i, i + DATE_BATCH_SIZE);

    const results = await Promise.all(
      batch.map(async (date) => {
        try {
          const day = await computeDayAvailability(context, date);
          return day.isAvailable ? date : null;
        } catch (error) {
          // One day with broken schedule data must not hide all other days.
          console.error(
            `available-dates: skipped ${date} for barber ${barberId}: ${error.message}`,
          );
          return null;
        }
      }),
    );

    availableDates.push(...results.filter(Boolean));
  }

  return {
    barberId,
    durationMinutes: context.serviceDurationMinutes,
    bookingFlow: context.flow,
    availableDates,
  };
};

// API 3: free slots of one date.
export const fetchAvailableSlots = async (barberId, date, serviceIds) => {
  validateAvailabilityDate(date);

  const ids = parseServiceIds(serviceIds);
  const context = await loadAvailabilityContext(barberId, ids);
  const day = await computeDayAvailability(context, date);

  return {
    barberId,
    // The app checks the reply against the salon and services it asked about.
    branchId: String(context.branchId),
    services: context.services.map((service) => ({ serviceId: String(service._id) })),
    date,
    durationMinutes: context.serviceDurationMinutes,
    bookingFlow: context.flow,
    availableSlots: day.availableSlots,
    blockedPeriods: day.blockedPeriods ?? [],
    ...(day.message && { message: day.message }),
  };
};
