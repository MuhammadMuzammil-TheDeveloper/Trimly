// No-show risk score (P4-38). All weights live here so they can be documented
// and tuned in one place.

export const HISTORY_MONTHS = 12; // older bookings are ignored
export const RECENT_DAYS = 30; // a no-show this recent adds extra risk

// score = 100 * noShows / (finished + SMOOTHING)      (weight: NO_SHOW)
//       +  40 * lateCancels / (finished + SMOOTHING)  (weight: LATE_CANCEL)
//       +   8 if the customer had a no-show in the last 30 days
//       -   5 per 200 loyalty points (at most 15 off)
// "finished" = completed + no-show + late-cancelled bookings. SMOOTHING keeps
// a single bad booking from jumping straight to 100.
export const WEIGHTS = Object.freeze({
  NO_SHOW: 100,
  LATE_CANCEL: 40,
  RECENT_NO_SHOW: 8,
});
export const SMOOTHING = 2;
export const LOYALTY_POINTS_PER_STEP = 200;
export const LOYALTY_STEP_DISCOUNT = 5;
export const LOYALTY_MAX_DISCOUNT = 15;

// A customer with no finished booking has no history to judge.
export const NEW_CUSTOMER_SCORE = 10;

export const LEVELS = Object.freeze({ MEDIUM_FROM: 20, HIGH_FROM: 45 });
