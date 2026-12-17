import * as loyaltyRepository from "../../repository/loyaltyRepository.js";

export const POINTS_PER_RUPEES = 100; // 1 point per Rs 100
export const BONUS_EVERY_VISITS = 5;
export const BONUS_POINTS = 20;

const sumPoints = (entries) => entries.reduce((total, e) => total + e.points, 0);

// Points earned before the ledger existed are kept as one opening row.
const ensureOpeningBalance = async (customerId) => {
  if (await loyaltyRepository.countEntries(customerId)) return;
  const points = await loyaltyRepository.getCachedBalance(customerId);
  if (!points) return;
  try {
    await loyaltyRepository.createEntry({
      customerId,
      type: "ADJUST",
      points,
      reason: "Opening balance",
      key: `opening:${customerId}`,
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
};

// Idempotent: one EARN row per booking, however many times it is called.
export const awardVisitPoints = async ({ customerId, bookingId, totalAmount }) => {
  const key = `earn:${bookingId}`;
  await ensureOpeningBalance(customerId);

  let entry = await loyaltyRepository.findEntryByKey(key);

  for (let attempt = 0; !entry && attempt < 5; attempt += 1) {
    const visitNumber = (await loyaltyRepository.countEarnEntries(customerId)) + 1;
    const bonus = visitNumber % BONUS_EVERY_VISITS === 0 ? BONUS_POINTS : 0;
    try {
      await loyaltyRepository.createEntry({
        customerId,
        bookingId,
        type: "EARN",
        points: Math.floor(totalAmount / POINTS_PER_RUPEES) + bonus,
        reason: bonus ? `Visit completed (includes ${bonus} bonus)` : "Visit completed",
        key,
        visitNumber,
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
    entry = await loyaltyRepository.findEntryByKey(key);
  }

  if (!entry) throw new Error("LOYALTY_AWARD_FAILED");

  const balance = sumPoints(await loyaltyRepository.findAllEntries(customerId));
  await loyaltyRepository.setCachedBalance(customerId, balance);
  return entry.points;
};

export const getAwardForBooking = async (bookingId) => {
  const entry = await loyaltyRepository.findEntryByKey(`earn:${bookingId}`);
  return entry ? entry.points : null;
};

export const getLoyaltySummary = async (userId) => {
  const entries = await loyaltyRepository.findAllEntries(userId);
  const completedCount = entries.filter((e) => e.type === "EARN").length;

  return {
    balance: entries.length
      ? sumPoints(entries)
      : await loyaltyRepository.getCachedBalance(userId),
    completedCount,
    visitsUntilBonus: BONUS_EVERY_VISITS - (completedCount % BONUS_EVERY_VISITS),
    // Redemption is not enabled until the team confirms conversion and caps.
    redeemablePoints: 0,
    nextExpiryAt: null,
  };
};

export const getLoyaltyHistory = async (userId, filters = {}) => {
  const page = Math.max(1, Number.parseInt(filters.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(filters.limit, 10) || 10));

  let balance = 0;
  const all = (await loyaltyRepository.findAllEntries(userId))
    .map((entry) => {
      balance += entry.points;
      return {
        _id: entry._id,
        bookingId: entry.bookingId,
        type: entry.type,
        points: entry.points,
        balanceAfter: balance,
        reason: entry.reason,
        createdAt: entry.createdAt,
      };
    })
    .reverse();

  return {
    items: all.slice((page - 1) * limit, page * limit),
    page,
    limit,
    total: all.length,
    totalPages: Math.ceil(all.length / limit),
  };
};
