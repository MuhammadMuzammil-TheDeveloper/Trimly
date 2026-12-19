import * as branchRepository from "../../repository/branchRepository.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as barberScheduleRepository from "../../repository/barberScheduleRepository.js";
import * as serviceDiscountRepository from "../../repository/serviceDiscountRepository.js";
import { createDiscountRecord, normalizeWindow } from "./serviceDiscountService.js";
import { matchingPercent } from "../booking/servicePricingService.js";
import { clockToMinutes } from "../../utils/karachiTime.js";
import * as suggestionRepository from "../../repository/discountSuggestionRepository.js";
import { findStatusesByNameArray } from "../../repository/statusRepository.js";
import { isBranchApproved } from "../../config/branchVisibility.js";
import { BLOCKING_STATUSES } from "../../config/bookingRules.js";
import {
  OCCUPANCY_THRESHOLD_PERCENT,
  DEFAULT_DAYS,
  SUGGESTION_STATUS,
  suggestedPercentFor,
} from "../../config/discountSuggestion.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

const toMinutes = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

const karachiToday = (now = new Date()) =>
  new Date(
    `${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(now)}T00:00:00.000Z`,
  );

const isoDate = (date) => date.toISOString().slice(0, 10);

const verifyBranchOwnership = async (ownerId, branchId) => {
  const branch = await branchRepository.findBranchById(branchId);
  if (!branch) throw new Error("BRANCH_NOT_FOUND");
  if (String(branch.ownerId) !== String(ownerId)) throw new Error("UNAUTHORIZED");
  if (!isBranchApproved(branch)) throw new Error("BRANCH_NOT_APPROVED");
  return branch;
};

const toView = (s) => ({
  suggestionId: s._id,
  date: s.date,
  occupancyPercent: s.occupancyPercent,
  bookedMinutes: s.bookedMinutes,
  capacityMinutes: s.capacityMinutes,
  suggestedDiscountPercent: s.suggestedDiscountPercent,
  status: s.status,
  reason: `Only ${s.occupancyPercent}% of the barbers' time is booked on ${s.date}. A ${s.suggestedDiscountPercent}% discount can fill the empty slots.`,
  ...(s.appliedServices?.length && { appliedServices: s.appliedServices }),
  ...(s.discountId && { discountId: s.discountId, startTime: s.startTime, endTime: s.endTime }),
});

// Working minutes of all available barbers of the salon, per weekday.
const loadCapacityByWeekday = async (branchId, firstDate, lastDate) => {
  const barbers = await barberProfileRepository.findBarbersByBranchId(branchId);
  const perDay = Object.fromEntries(WEEKDAYS.map((d) => [d, []]));

  for (const barber of barbers) {
    const schedules = await barberScheduleRepository.findBarberSchedules(barber._id);
    for (const schedule of schedules) {
      if (!schedule.isWorkingDay || !perDay[schedule.dayOfWeek]) continue;
      let minutes = toMinutes(schedule.endTime) - toMinutes(schedule.startTime);
      if (schedule.breakStart && schedule.breakEnd) {
        minutes -= toMinutes(schedule.breakEnd) - toMinutes(schedule.breakStart);
      }
      perDay[schedule.dayOfWeek].push({
        minutes: Math.max(0, minutes),
        unavailableFrom: barber.unavailableFrom && isoDate(new Date(barber.unavailableFrom)),
        unavailableTo: barber.unavailableTo && isoDate(new Date(barber.unavailableTo)),
      });
    }
  }
  return perDay;
};

// Share of the salon's working time that is booked on each upcoming day.
export const calculateOccupancy = async (branchId, days, now = new Date()) => {
  const first = new Date(karachiToday(now).getTime() + DAY_MS); // tomorrow
  const dates = Array.from({ length: days }, (_, i) => new Date(first.getTime() + i * DAY_MS));
  const end = new Date(first.getTime() + days * DAY_MS);

  const statuses = await findStatusesByNameArray(BLOCKING_STATUSES, "BOOKING");
  const [bookings, capacity] = await Promise.all([
    suggestionRepository.findBranchBookings(branchId, first, end, statuses.map((s) => s._id)),
    loadCapacityByWeekday(branchId),
  ]);

  return dates.map((date) => {
    const day = isoDate(date);
    const capacityMinutes = capacity[WEEKDAYS[date.getUTCDay()]]
      .filter((c) => !(c.unavailableFrom && day >= c.unavailableFrom && day <= c.unavailableTo))
      .reduce((sum, c) => sum + c.minutes, 0);
    const bookedMinutes = bookings
      .filter((b) => isoDate(b.bookingDate) === day)
      .reduce((sum, b) => sum + (toMinutes(b.endTime) - toMinutes(b.startTime)), 0);
    const occupancyPercent = capacityMinutes
      ? Math.min(100, Math.round((bookedMinutes / capacityMinutes) * 1000) / 10)
      : null;
    return { date: day, bookedMinutes, capacityMinutes, occupancyPercent };
  });
};

export const getDiscountSuggestions = async (ownerId, branchId, days = DEFAULT_DAYS) => {
  await verifyBranchOwnership(ownerId, branchId);

  const occupancy = await calculateOccupancy(branchId, days);
  const existing = await suggestionRepository.findSuggestionsByBranchAndDates(
    branchId,
    occupancy.map((o) => o.date),
  );
  const byDate = new Map(existing.map((s) => [s.date, s]));
  const result = [];

  for (const day of occupancy) {
    const current = byDate.get(day.date);
    const isLow =
      day.occupancyPercent !== null && day.occupancyPercent < OCCUPANCY_THRESHOLD_PERCENT;

    if (current && current.status !== SUGGESTION_STATUS.PENDING) {
      result.push(toView(current)); // already decided: keep the owner's answer
    } else if (!isLow) {
      // Only a still pending suggestion is expired: a decision made meanwhile wins.
      if (current) {
        await suggestionRepository.updateSuggestion(
          current._id,
          { status: SUGGESTION_STATUS.EXPIRED },
          SUGGESTION_STATUS.PENDING,
        );
      }
    } else {
      const data = {
        occupancyPercent: day.occupancyPercent,
        bookedMinutes: day.bookedMinutes,
        capacityMinutes: day.capacityMinutes,
        suggestedDiscountPercent: suggestedPercentFor(day.occupancyPercent),
      };
      let saved;
      if (current) {
        // Refresh only if nobody decided it in the meantime.
        saved =
          (await suggestionRepository.updateSuggestion(
            current._id,
            { ...data, status: SUGGESTION_STATUS.PENDING },
            SUGGESTION_STATUS.PENDING,
          )) ?? (await suggestionRepository.findSuggestionById(current._id, branchId));
      } else {
        try {
          saved = await suggestionRepository.createSuggestion({ branchId, date: day.date, ...data });
        } catch (error) {
          if (error.code !== 11000) throw error;
          // A parallel refresh created it first.
          [saved] = await suggestionRepository.findSuggestionsByBranchAndDates(branchId, [day.date]);
        }
      }
      result.push(toView(saved));
    }
  }

  return {
    branchId,
    thresholdPercent: OCCUPANCY_THRESHOLD_PERCENT,
    daysChecked: days,
    totalSuggestions: result.length,
    suggestions: result,
  };
};

const loadPendingSuggestion = async (branchId, suggestionId) => {
  const suggestion = await suggestionRepository.findSuggestionById(suggestionId, branchId);
  if (!suggestion) throw new Error("SUGGESTION_NOT_FOUND");
  if (suggestion.status !== SUGGESTION_STATUS.PENDING) throw new Error("SUGGESTION_ALREADY_DECIDED");
  if (suggestion.date <= isoDate(karachiToday()) ) throw new Error("SUGGESTION_EXPIRED");
  return suggestion;
};

export const acceptDiscountSuggestion = async (
  ownerId,
  suggestionId,
  { branchId, serviceIds, discountPercentage, startTime, endTime },
) => {
  await verifyBranchOwnership(ownerId, branchId);
  const suggestion = await loadPendingSuggestion(branchId, suggestionId);

  const services = await suggestionRepository.findActiveServicesWithDiscount(branchId);
  const chosen = serviceIds
    ? serviceIds.map((id) => services.find((s) => String(s._id) === String(id)))
    : services;
  if (!chosen.length || chosen.some((s) => !s)) throw new Error("INVALID_SERVICE");

  const percent = discountPercentage ?? suggestion.suggestedDiscountPercent;
  // Checked before anything is claimed, so a bad window changes nothing.
  const window = normalizeWindow({ date: suggestion.date, startTime, endTime });

  // What each service already had in this window (highest wins, so this is
  // only for the owner to see).
  const existing = await serviceDiscountRepository.findActiveByBranchDate(branchId, suggestion.date);
  const windowStart = clockToMinutes(window.startTime);
  const appliedServices = chosen.map((service) => ({
    serviceId: service._id,
    previousDiscountPercent: matchingPercent(existing, service._id, windowStart),
    discountPercent: percent,
  }));

  // Claim the suggestion first. Only one of Accept and Ignore can win; the
  // loser gets SUGGESTION_ALREADY_DECIDED and nothing else is changed.
  const claimed = await suggestionRepository.updateSuggestion(
    suggestion._id,
    { status: SUGGESTION_STATUS.ACCEPTED, decidedAt: new Date(), ...window },
    SUGGESTION_STATUS.PENDING,
  );
  if (!claimed) throw new Error("SUGGESTION_ALREADY_DECIDED");

  let discount;
  try {
    discount = await createDiscountRecord({
      branchId,
      serviceIds: serviceIds ? chosen.map((s) => s._id) : [],
      date: suggestion.date,
      ...window,
      percent,
      source: "SUGGESTION",
      suggestionId: suggestion._id,
      createdBy: ownerId,
    });
    const saved = await suggestionRepository.updateSuggestion(suggestion._id, {
      discountId: discount._id,
      appliedServices,
    });
    return toView(saved);
  } catch (error) {
    // The discount was not fully created: undo the claim so the owner can retry.
    if (discount) await serviceDiscountRepository.deleteDiscount(discount._id);
    await suggestionRepository.updateSuggestion(
      suggestion._id,
      { status: SUGGESTION_STATUS.PENDING, decidedAt: null, discountId: null, startTime: null, endTime: null, appliedServices: [] },
      SUGGESTION_STATUS.ACCEPTED,
    );
    throw error;
  }
};

export const ignoreDiscountSuggestion = async (ownerId, suggestionId, { branchId }) => {
  await verifyBranchOwnership(ownerId, branchId);
  const suggestion = await loadPendingSuggestion(branchId, suggestionId);
  const saved = await suggestionRepository.updateSuggestion(
    suggestion._id,
    { status: SUGGESTION_STATUS.IGNORED, decidedAt: new Date() },
    SUGGESTION_STATUS.PENDING,
  );
  if (!saved) throw new Error("SUGGESTION_ALREADY_DECIDED");
  return toView(saved);
};
