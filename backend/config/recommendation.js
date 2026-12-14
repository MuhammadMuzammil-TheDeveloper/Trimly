// Rule-based recommendation settings (salons, barbers, services).
// All weights in a profile sum to 1, so the final score is always 0..1.

// Booking statuses that count as a real signal of customer preference/demand.
// Cancelled, rejected, expired, no-show and pending bookings are ignored.
export const RECOMMENDATION_BOOKING_STATUSES = Object.freeze([
  "COMPLETED",
  "CONFIRMED",
  "IN_PROGRESS",
]);

export const RECOMMENDATION_LIMITS = Object.freeze({
  DEFAULT: 10,
  MAX: 20,
});

// Bayesian smoothing: pulls ratings with very few reviews toward the
// platform-wide average so one 5-star review cannot outrank 100 great ones.
export const RATING_PRIOR_WEIGHT = 5;
// Used only when there are no reviews anywhere on the platform yet.
export const DEFAULT_PRIOR_RATING = 3.5;

export const RECOMMENDATION_STRATEGY = Object.freeze({
  COLD_START: "COLD_START_TOP_RATED_AND_POPULAR",
  PERSONALIZED: "PERSONALIZED_BOOKING_HISTORY",
});

export const MATCH_TYPE = Object.freeze({
  PERSONALIZED: "PERSONALIZED",
  TOP_RATED: "TOP_RATED",
});

// Customers WITH booking history.
export const SALON_WEIGHTS = Object.freeze({
  quality: 0.3,
  sentiment: 0.1,
  popularity: 0.1,
  affinity: 0.3,
  ownRating: 0.15,
  area: 0.05,
});

export const BARBER_WEIGHTS = Object.freeze({
  quality: 0.3,
  sentiment: 0.1,
  popularity: 0.1,
  affinity: 0.25,
  ownRating: 0.1,
  branchAffinity: 0.1,
  specialty: 0.05,
});

export const SERVICE_WEIGHTS = Object.freeze({
  affinity: 0.3,
  category: 0.15,
  quality: 0.2,
  sentiment: 0.05,
  popularity: 0.15,
  branchAffinity: 0.1,
  discount: 0.05,
});

// Cold-start customers (no booking history): ratings, reviews, popularity only.
export const COLD_START_SALON_WEIGHTS = Object.freeze({
  quality: 0.55,
  sentiment: 0.2,
  popularity: 0.25,
});

export const COLD_START_BARBER_WEIGHTS = Object.freeze({
  quality: 0.55,
  sentiment: 0.2,
  popularity: 0.25,
});

export const COLD_START_SERVICE_WEIGHTS = Object.freeze({
  popularity: 0.45,
  quality: 0.35,
  sentiment: 0.1,
  discount: 0.1,
});

export const MAX_SERVICE_DISCOUNT_PERCENT = 70; // matches serviceModel max

// A factor is only quoted in "Why recommended?" when it is clearly positive.
export const REASON_THRESHOLDS = Object.freeze({
  minAvgRating: 4.0,
  minPositiveShare: 0.6,
  minPopularity: 0.4,
  minOwnRating: 4,
  maxReasons: 3,
});
