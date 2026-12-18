// Off-peak discount suggestions (P4-39).

export const OCCUPANCY_THRESHOLD_PERCENT = 35; // suggest below this
export const DEFAULT_DAYS = 7;
export const MAX_DAYS = 14;
export const MAX_DISCOUNT_PERCENT = 70; // same limit as Service.discountPercentage

// The emptier the day, the bigger the suggested discount.
export const DISCOUNT_TIERS = Object.freeze([
  { below: 15, percent: 20 },
  { below: 25, percent: 15 },
  { below: OCCUPANCY_THRESHOLD_PERCENT, percent: 10 },
]);

export const SUGGESTION_STATUS = Object.freeze({
  PENDING: "PENDING",
  ACCEPTED: "ACCEPTED",
  IGNORED: "IGNORED",
  EXPIRED: "EXPIRED",
});

export const suggestedPercentFor = (occupancyPercent) =>
  DISCOUNT_TIERS.find((tier) => occupancyPercent < tier.below)?.percent ?? 0;
