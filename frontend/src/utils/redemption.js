// P4-31 redemption: the server prices every discount in a five-minute, single-use quote.
// The app only chooses how many points to ask about and shows the quoted amounts.

export const BLOCK = 100;

// Refusals about the points themselves. They only apply to a booking that asked to spend points.
// START_TIME_PASSED is not here: it is about the appointment and has its own recovery.
export const QUOTE_CODES = ['QUOTE_EXPIRED', 'QUOTE_ALREADY_USED', 'QUOTE_INVALID', 'QUOTE_MISMATCH', 'PRICE_CHANGED',
  'INSUFFICIENT_POINTS', 'POINTS_EXCEED_DISCOUNT_CAP', 'REDEMPTION_UNAVAILABLE', 'REDEMPTION_NOT_AVAILABLE_IN_QUEUE',
  'INVALID_POINTS', 'INVALID_POINTS_INCREMENT', 'QUOTE_TIME_REQUIRED'];

// One quote belongs to one account, barber, set of services, date, time, eligibility and number of points.
export const selectionKey = ({ account, barberProfileId, serviceIds, date, startTime, points, enabled = true }) =>
  JSON.stringify([account || '', barberProfileId || '', [...(serviceIds || [])].sort(), date || '', startTime || '', points || 0, !!enabled]);

// Amounts are compared in paisa, so 249.9 and 249.89999999999998 are the same price.
const paisa = value => Math.round(value * 100);
export const sameMoney = (a, b) => Number.isFinite(a) && Number.isFinite(b) && paisa(a) === paisa(b);
const money = value => Number.isFinite(value) && value >= 0;

// The quote fields the app relies on, or null when the reply cannot be trusted.
// This checks that the server's amounts agree with each other. It does not price anything.
export function readQuote(data, points, now = Date.now()) {
  if (!data || data.pointsToRedeem !== points || data.currency !== 'PKR' ||
      typeof data.quoteId !== 'string' || !/^[a-f\d]{24}$/i.test(data.quoteId)) return null;
  const { subtotal, discountAmount, totalAmount, depositAmount } = data;
  const expiresAt = Date.parse(data.expiresAt);
  if (![subtotal, discountAmount, totalAmount, depositAmount].every(money) || !(expiresAt > now) ||
      paisa(discountAmount) > paisa(subtotal) || paisa(depositAmount) > paisa(totalAmount) ||
      paisa(subtotal) - paisa(discountAmount) !== paisa(totalAmount)) return null;
  // P4-39: the original price and the salon's own discount, when the server sends them (zero is kept).
  const hasOriginal = money(data.originalSubtotal) && money(data.serviceDiscountAmount);
  if (hasOriginal && paisa(data.originalSubtotal) - paisa(data.serviceDiscountAmount) !== paisa(subtotal)) return null;
  return {
    originalSubtotal: hasOriginal ? data.originalSubtotal : subtotal,
    serviceDiscountAmount: hasOriginal ? data.serviceDiscountAmount : 0,
    quoteId: data.quoteId,
    points,
    subtotal,
    discountAmount,
    totalAmount,
    depositAmount,
    // Shown only: the server records the cash due at completion.
    remaining: (paisa(totalAmount) - paisa(depositAmount)) / 100,
    expiresAt,
  };
}

// Whether a created booking carries exactly the discount that was submitted (TIMER and OFF_PEAK).
export const confirmsQuote = (booking, quote) =>
  !!booking && !!quote && booking.quoteId === quote.quoteId && booking.pointsToRedeem === quote.points &&
  ['subtotal', 'discountAmount', 'totalAmount', 'depositAmount'].every(field => sameMoney(booking[field], quote[field]));

// Leave a few seconds so a quote does not run out while the request travels.
export const MARGIN = 15000;
export const quoteLive = (quote, now = Date.now()) => !!quote && quote.expiresAt - now > MARGIN;

// Whole blocks the customer may ask about: never above the balance the server says can be spent.
export const stepPoints = (points, delta, redeemable) =>
  Math.max(0, Math.min(Math.floor((redeemable || 0) / BLOCK) * BLOCK, points + delta * BLOCK));

export const quoteMessage = error => error?.response?.data?.error?.message || error?.response?.data?.message ||
  (error?.isAxiosError && !error.response ? 'No connection. The discount was not checked.' : 'The discount could not be checked.');
