import * as riskRepository from "../../repository/riskRepository.js";
import { findStatusByName } from "../../repository/statusRepository.js";
import {
  HISTORY_MONTHS,
  RECENT_DAYS,
  WEIGHTS,
  SMOOTHING,
  LOYALTY_POINTS_PER_STEP,
  LOYALTY_STEP_DISCOUNT,
  LOYALTY_MAX_DISCOUNT,
  NEW_CUSTOMER_SCORE,
  LEVELS,
} from "../../config/noShowRisk.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export const levelOf = (score) => {
  if (score >= LEVELS.HIGH_FROM) return "HIGH";
  return score >= LEVELS.MEDIUM_FROM ? "MEDIUM" : "LOW";
};

// Pure scoring rule, so it can be tested without a database.
export const scoreFromHistory = (history = {}, loyaltyPoints = 0) => {
  const {
    completed = 0,
    noShows = 0,
    lateCancels = 0,
    recentNoShows = 0,
  } = history;
  const finished = completed + noShows + lateCancels;

  if (finished === 0) {
    return {
      score: NEW_CUSTOMER_SCORE,
      level: levelOf(NEW_CUSTOMER_SCORE),
      newCustomer: true,
      factors: { finishedBookings: 0, noShows: 0, lateCancels: 0, recentNoShows: 0, loyaltyDiscount: 0 },
    };
  }

  const loyaltyDiscount = Math.min(
    LOYALTY_MAX_DISCOUNT,
    Math.floor(loyaltyPoints / LOYALTY_POINTS_PER_STEP) * LOYALTY_STEP_DISCOUNT,
  );
  const raw =
    (WEIGHTS.NO_SHOW * noShows + WEIGHTS.LATE_CANCEL * lateCancels) /
      (finished + SMOOTHING) +
    (recentNoShows > 0 ? WEIGHTS.RECENT_NO_SHOW : 0) -
    loyaltyDiscount;
  const score = Math.max(0, Math.min(100, Math.round(raw)));

  return {
    score,
    level: levelOf(score),
    newCustomer: false,
    factors: { finishedBookings: finished, noShows, lateCancels, recentNoShows, loyaltyDiscount },
  };
};

// Risk of many customers with 3 queries in total (not 3 per customer).
export const calculateRisksForCustomers = async (customerIds, now = new Date()) => {
  const ids = [...new Set(customerIds.filter(Boolean).map(String))];
  const result = new Map();
  if (!ids.length) return result;

  const [completed, noShow, cancelled] = await Promise.all(
    ["COMPLETED", "NO_SHOW", "CANCELLED"].map((name) =>
      findStatusByName(name, "BOOKING"),
    ),
  );
  const from = new Date(now);
  from.setUTCMonth(from.getUTCMonth() - HISTORY_MONTHS);

  const [rows, users] = await Promise.all([
    riskRepository.aggregateCustomerOutcomes(
      ids,
      { completedId: completed?._id, noShowId: noShow?._id, cancelledId: cancelled?._id },
      from,
      new Date(now.getTime() - RECENT_DAYS * DAY_MS),
    ),
    riskRepository.findLoyaltyPointsByUserIds(ids),
  ]);

  const history = new Map(rows.map((r) => [String(r._id), r]));
  const points = new Map(users.map((u) => [String(u._id), u.loyaltyPoints || 0]));
  for (const id of ids) {
    result.set(id, scoreFromHistory(history.get(id), points.get(id) || 0));
  }
  return result;
};

// Kept for existing callers: returns only the 0-100 number.
export const calculateCustomerRiskScore = async (customerId) => {
  const map = await calculateRisksForCustomers([customerId]);
  return map.get(String(customerId))?.score ?? 0;
};

// Adds riskScore / riskLevel / riskFactors to bookings that have a customer.
export const attachRisk = async (bookings) => {
  const risks = await calculateRisksForCustomers(
    bookings.map((b) => b.customerId?._id ?? b.customerId),
  );
  return bookings.map((b) => {
    const risk = risks.get(String(b.customerId?._id ?? b.customerId));
    // No risk information is null, never "0 / LOW": that would claim the
    // customer has a good record. A calculated score of 0 is kept as 0.
    return {
      ...b,
      riskScore: risk?.score ?? null,
      riskLevel: risk?.level ?? null,
      riskFactors: risk?.factors ?? null,
    };
  });
};
