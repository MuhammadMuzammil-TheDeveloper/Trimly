// Loyalty redemption policy (SRS BR-5). Earning rules stay in
// services/customer/loyaltyService.js.
//
// 100 points are worth PKR 50. Points are spent in whole blocks of 100, and
// one booking can be discounted by at most 30% of its price before the
// discount. Points do not expire.
export const LOYALTY_POLICY = {
  version: "BR-5/1",
  pointsPerBlock: 100,
  rupeesPerBlock: 50,
  maxDiscountRate: 0.3,
  quoteMinutes: 5,
};

// Redemption can be switched off without a deploy: LOYALTY_REDEMPTION_ENABLED=false.
// Earning, balance and history are never affected.
export const isRedemptionEnabled = () =>
  String(process.env.LOYALTY_REDEMPTION_ENABLED ?? "true").toLowerCase() !== "false";

const roundMoney = (value) => Math.round(value * 100) / 100;

// The discount `points` give. 100 points -> PKR 50.
export const discountForPoints = (points) =>
  roundMoney((points / LOYALTY_POLICY.pointsPerBlock) * LOYALTY_POLICY.rupeesPerBlock);

// The most points a bill of `subtotal` can use (whole blocks only).
export const maxPointsForSubtotal = (subtotal) => {
  const maxDiscount = roundMoney(subtotal * LOYALTY_POLICY.maxDiscountRate);
  const blocks = Math.floor(maxDiscount / LOYALTY_POLICY.rupeesPerBlock);
  return blocks * LOYALTY_POLICY.pointsPerBlock;
};
