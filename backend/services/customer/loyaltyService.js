import * as loyaltyRepository from "../../repository/loyaltyRepository.js";
import * as loyaltyQuoteRepository from "../../repository/loyaltyQuoteRepository.js";
import { calculateDeposit } from "../../config/bookingRules.js";
import {
  LOYALTY_POLICY,
  discountForPoints,
  isRedemptionEnabled,
  maxPointsForSubtotal,
} from "../../config/loyaltyRules.js";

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
  let created = false;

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
      created = true;
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
    entry = await loyaltyRepository.findEntryByKey(key);
  }

  if (!entry) throw new Error("LOYALTY_AWARD_FAILED");

  // Added to the balance, not recalculated, so a spend happening at the same
  // moment is never overwritten.
  if (created && entry.points) {
    await loyaltyRepository.creditCachedBalance(customerId, entry.points);
  }
  return entry.points;
};

export const getAwardForBooking = async (bookingId) => {
  const entry = await loyaltyRepository.findEntryByKey(`earn:${bookingId}`);
  return entry ? entry.points : null;
};

export const getLoyaltySummary = async (userId) => {
  const entries = await loyaltyRepository.findAllEntries(userId);
  const completedCount = entries.filter((e) => e.type === "EARN").length;

  const balance = entries.length
    ? sumPoints(entries)
    : await loyaltyRepository.getCachedBalance(userId);

  return {
    balance,
    completedCount,
    visitsUntilBonus: BONUS_EVERY_VISITS - (completedCount % BONUS_EVERY_VISITS),
    // Whole blocks of points that could be spent. The cap of a particular bill
    // is only known by the quote.
    redeemablePoints: redeemablePointsOf(balance),
    // Points do not expire.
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

// ======================================
// REDEMPTION (phase 13)
// ======================================

export const redeemablePointsOf = (balance) =>
  isRedemptionEnabled()
    ? Math.floor(Math.max(0, balance) / LOYALTY_POLICY.pointsPerBlock) *
      LOYALTY_POLICY.pointsPerBlock
    : 0;

// An error the controllers turn into { success: false, error: { code, message } }.
const refuse = (code, message, statusCode = 409, details = undefined) => {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  if (details) error.details = details;
  return error;
};

export const loyaltyRefusal = refuse;

// The booking choice a quote is bound to: barber, services with their prices,
// date and time. Any change gives a different string.
export const selectionKeyOf = ({ barberProfileId, services, date, startTime }) =>
  JSON.stringify([
    String(barberProfileId),
    services
      .map((s) => [String(s.serviceId ?? s._id), s.price])
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
    date,
    startTime,
  ]);

// What spending `points` on a bill of `subtotal` means, or the reason it is refused.
export const priceRedemption = (subtotal, points) => {
  if (!isRedemptionEnabled()) {
    throw refuse("REDEMPTION_UNAVAILABLE", "Spending points is not available right now");
  }
  if (!Number.isInteger(points) || points <= 0) {
    throw refuse("INVALID_POINTS", "Points must be a whole number above 0", 400);
  }
  if (points % LOYALTY_POLICY.pointsPerBlock !== 0) {
    throw refuse(
      "INVALID_POINTS_INCREMENT",
      `Points can be spent in blocks of ${LOYALTY_POLICY.pointsPerBlock}`,
      400,
    );
  }
  const maxPoints = maxPointsForSubtotal(subtotal);
  if (points > maxPoints) {
    throw refuse(
      "POINTS_EXCEED_DISCOUNT_CAP",
      maxPoints > 0
        ? `At most ${maxPoints} points can be used on this booking`
        : "This booking is too small to use points",
    );
  }
  const discountAmount = discountForPoints(points);
  const totalAmount = Math.round((subtotal - discountAmount) * 100) / 100;
  return {
    subtotal,
    discountAmount,
    pointsToRedeem: points,
    totalAmount,
    depositAmount: calculateDeposit(totalAmount),
  };
};

// The points the customer can spend now, from the ledger (the opening balance
// of an old account is written first).
const spendableBalance = async (customerId) => {
  await ensureOpeningBalance(customerId);
  return sumPoints(await loyaltyRepository.findAllEntries(customerId));
};

const assertEnoughPoints = async (customerId, points) => {
  if ((await spendableBalance(customerId)) < points) {
    throw refuse("INSUFFICIENT_POINTS", "You do not have enough points");
  }
};

// A priced, five minute offer for one booking choice. Spends nothing.
export const createRedemptionQuote = async (customerId, { selection, subtotal, points }) => {
  const priced = priceRedemption(subtotal, points);
  await assertEnoughPoints(customerId, points);

  const expiresAt = new Date(Date.now() + LOYALTY_POLICY.quoteMinutes * 60 * 1000);
  const quote = await loyaltyQuoteRepository.createQuote({
    customerId,
    selection,
    points,
    subtotal,
    discountAmount: priced.discountAmount,
    totalAmount: priced.totalAmount,
    depositAmount: priced.depositAmount,
    policyVersion: LOYALTY_POLICY.version,
    expiresAt,
  });
  return { ...priced, currency: "PKR", quoteId: String(quote._id), expiresAt };
};

// Checks a quote against the booking being created. Changes nothing.
export const checkQuoteForBooking = async (
  customerId,
  { quoteId, redeemPoints, selection, subtotal },
) => {
  const quote = await loyaltyQuoteRepository.findQuote(quoteId, customerId);
  if (!quote) {
    throw refuse("QUOTE_INVALID", "This discount offer is not valid. Check the discount again.");
  }
  if (quote.consumedAt) {
    throw refuse("QUOTE_ALREADY_USED", "This discount offer was already used. Check the discount again.");
  }
  if (new Date(quote.expiresAt) <= new Date()) {
    throw refuse("QUOTE_EXPIRED", "Your quote expired. Check the discount again.");
  }
  if (quote.policyVersion !== LOYALTY_POLICY.version || quote.points !== redeemPoints) {
    throw refuse("QUOTE_MISMATCH", "The discount no longer matches. Check the discount again.");
  }
  if (quote.subtotal !== subtotal) {
    throw refuse("PRICE_CHANGED", "The price changed. Check the discount again.", 409, {
      currentSubtotal: subtotal,
    });
  }
  if (quote.selection !== selection) {
    throw refuse("QUOTE_MISMATCH", "The discount was for a different booking. Check the discount again.");
  }

  // The rules and the balance are checked again, not trusted from the quote.
  const priced = priceRedemption(subtotal, redeemPoints);
  await assertEnoughPoints(customerId, redeemPoints);
  return { ...priced, quoteId: String(quote._id) };
};

// Uses the quote up. Only one request can do it.
export const consumeQuote = async (customerId, quoteId) => {
  const quote = await loyaltyQuoteRepository.consumeQuote(quoteId, customerId);
  if (!quote) {
    throw refuse("QUOTE_ALREADY_USED", "This discount offer was already used or expired. Check the discount again.");
  }
  return quote;
};

export const attachQuoteToBooking = (quoteId, bookingId) =>
  loyaltyQuoteRepository.attachBooking(quoteId, bookingId);

// The booking was not created: the quote can be used again.
export const releaseQuote = async (quoteId) => {
  try {
    await loyaltyQuoteRepository.releaseQuote(quoteId);
  } catch (error) {
    console.error("Loyalty quote release error:", error.message);
  }
};

// Takes the points of a booking from the customer. One REDEEM row per booking,
// however often it is called, and the balance can never go below zero.
export const redeemPointsForBooking = async ({ customerId, bookingId, points }) => {
  const key = `redeem:${bookingId}`;
  if (await loyaltyRepository.findEntryByKey(key)) return { alreadyRedeemed: true };

  await ensureOpeningBalance(customerId);
  const debited = await loyaltyRepository.debitCachedBalance(customerId, points);
  if (!debited) {
    throw refuse("INSUFFICIENT_POINTS", "You do not have enough points");
  }

  try {
    await loyaltyRepository.createEntry({
      customerId,
      bookingId,
      type: "REDEEM",
      points: -points,
      reason: "Points used on a booking",
      key,
    });
  } catch (error) {
    // The row was not saved (or an earlier call saved it): give the points back.
    await loyaltyRepository.creditCachedBalance(customerId, points);
    if (error.code === 11000) return { alreadyRedeemed: true };
    throw error;
  }
  return { redeemed: true };
};

// Gives the points of a booking back (the deposit was refunded, or the booking
// failed before it was confirmed). Does nothing if none were taken, and only
// once however often it is called.
export const restoreRedeemedPoints = async (bookingId, reason = "Points returned") => {
  const redeem = await loyaltyRepository.findEntryByKey(`redeem:${bookingId}`);
  if (!redeem) return 0;

  const points = -redeem.points;
  try {
    await loyaltyRepository.createEntry({
      customerId: redeem.customerId,
      bookingId,
      type: "ADJUST",
      points,
      reason,
      key: `restore:${bookingId}`,
    });
  } catch (error) {
    if (error.code === 11000) return 0;
    throw error;
  }
  await loyaltyRepository.creditCachedBalance(redeem.customerId, points);
  return points;
};

// For rollback and refund paths, where a loyalty problem must not hide the
// real outcome.
export const restorePointsQuietly = async (bookingId, reason) => {
  try {
    return await restoreRedeemedPoints(bookingId, reason);
  } catch (error) {
    console.error("Loyalty restore error:", error.message);
    return 0;
  }
};
