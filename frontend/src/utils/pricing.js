// P4-39: booking prices come from the server. The app only checks that the amounts agree with each
// other, keeps zeroes as zeroes and shows them. Nothing here works out a discount.

// Amounts are compared in paisa so 249.9 and 249.89999999999998 are the same price.
const paisa = value => Math.round(value * 100);
const money = value => Number.isFinite(value) && value >= 0;
const same = (a, b) => paisa(a) === paisa(b);

// One price block as the server sends it (quote, create reply or stored booking).
// Returns null when any amount is missing, negative or does not add up. Zero is a real amount.
export function readPrice(data, { points = 0 } = {}) {
  if (!data || typeof data !== 'object') return null;
  if (data.currency !== undefined && data.currency !== 'PKR') return null;
  if ((data.pointsToRedeem ?? 0) !== points) return null;
  const { originalSubtotal, serviceDiscountAmount, subtotal, totalAmount, depositAmount, remainingAmount } = data;
  const loyalty = data.discountAmount;
  if (![originalSubtotal, serviceDiscountAmount, subtotal, loyalty, totalAmount, depositAmount, remainingAmount].every(money)) return null;
  if (!same(originalSubtotal - serviceDiscountAmount, subtotal) || !same(subtotal - loyalty, totalAmount) ||
      paisa(depositAmount) > paisa(totalAmount) || !same(totalAmount - depositAmount, remainingAmount)) return null;
  return {
    originalSubtotal, serviceDiscountAmount, subtotal, discountAmount: loyalty, totalAmount, depositAmount, remainingAmount,
    quoteId: typeof data.quoteId === 'string' && /^[a-f\d]{24}$/i.test(data.quoteId) ? data.quoteId : null,
    expiresAt: Number.isFinite(Date.parse(data.expiresAt)) ? Date.parse(data.expiresAt) : null,
  };
}

// The rows of a price breakdown, in order. Only rows that carry an amount are listed; a discount of
// zero is left out of the list but a total of zero is still shown.
export function priceRows(price, { pointsLabel = 'Points discount' } = {}) {
  if (!price) return [];
  const rows = [{ key: 'services', label: 'Services', amount: price.originalSubtotal }];
  if (price.serviceDiscountAmount > 0) rows.push({ key: 'service', label: 'Salon discount', amount: -price.serviceDiscountAmount });
  if (price.discountAmount > 0) rows.push({ key: 'points', label: pointsLabel, amount: -price.discountAmount });
  rows.push({ key: 'total', label: 'Total', amount: price.totalAmount, bold: true });
  rows.push({ key: 'deposit', label: 'Deposit (30%)', amount: price.depositAmount });
  rows.push({ key: 'remaining', label: 'Pay at the salon', amount: price.remainingAmount });
  return rows;
}

// A stored booking keeps the prices it was made with. Older bookings have no service discount fields.
export function bookingPrice(booking) {
  if (!booking || !money(Number(booking.totalAmount))) return null;
  const total = Number(booking.totalAmount);
  const loyalty = money(Number(booking.discountAmount)) ? Number(booking.discountAmount) : 0;
  const subtotal = money(Number(booking.subtotal)) ? Number(booking.subtotal) : total + loyalty;
  const original = money(Number(booking.originalSubtotal)) ? Number(booking.originalSubtotal) : subtotal;
  return { originalSubtotal: original, serviceDiscountAmount: Math.max(0, original - subtotal),
    subtotal, discountAmount: loyalty, totalAmount: total };
}

// A refusal because the price moved after the customer saw it.
export const PRICE_CHANGED = 'PRICE_CHANGED';
export const changedTotal = error => {
  const details = error?.response?.data?.error?.details;
  return Number.isFinite(details?.currentTotalAmount) ? details.currentTotalAmount : null;
};
