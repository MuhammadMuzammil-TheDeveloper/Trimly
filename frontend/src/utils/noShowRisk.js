// P4-38: reads the no-show risk the server attaches to barber bookings.
// The score, level and counts come from the server; nothing is calculated here.

const LEVELS = {
  LOW: { label: 'Low risk', tone: 'low' },
  MEDIUM: { label: 'Medium risk', tone: 'medium' },
  HIGH: { label: 'High risk', tone: 'high' },
};

// Statuses where the customer has not arrived yet, so the risk is useful.
const UPCOMING = ['PENDING', 'PENDING_BARBER', 'PENDING_CUSTOMER', 'PENDING_BARBER_APPROVAL',
  'PENDING_CUSTOMER_RESCHEDULE', 'CONFIRMED', 'ACCEPTED'];

const count = value => Number.isInteger(value) && value >= 0;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Only the fields the barber screens need; never the customer's id.
export const pickRisk = booking => {
  if (!booking || typeof booking !== 'object') return {};
  const { riskScore, riskLevel, riskFactors } = booking;
  return { riskScore, riskLevel, riskFactors };
};

// null = show nothing (missing, invalid, or the server could not score this customer).
export function riskView(item, status) {
  if (!item) return null;
  if (status && !UPCOMING.includes(String(status).toUpperCase())) return null;
  const f = item.riskFactors;
  // The server sends factors only when it scored a real customer.
  if (!f || typeof f !== 'object' || !count(f.finishedBookings)) return null;
  if (f.finishedBookings === 0) return { tone: 'new', label: 'New customer', score: null, lines: [] };
  const level = LEVELS[item.riskLevel];
  const score = item.riskScore;
  if (!level || !Number.isInteger(score) || score < 0 || score > 100) return null;
  const lines = [`${plural(f.finishedBookings, 'finished booking')} in the last 12 months`];
  if (count(f.noShows) && f.noShows) lines.push(`${plural(f.noShows, 'no-show')}`);
  if (count(f.lateCancels) && f.lateCancels) lines.push(`${plural(f.lateCancels, 'late cancellation')}`);
  if (count(f.recentNoShows) && f.recentNoShows) lines.push(`${plural(f.recentNoShows, 'no-show')} in the last 30 days`);
  if (count(f.loyaltyDiscount) && f.loyaltyDiscount) lines.push(`Loyalty points lowered the score by ${f.loyaltyDiscount}`);
  if (lines.length === 1) lines.push('No no-shows or late cancellations');
  return { tone: level.tone, label: level.label, score, lines };
}
