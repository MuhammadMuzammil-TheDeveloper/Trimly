// P4-45: reading GET /api/owner/statistics for the owner charts (used when m7Charts is on).
// Amounts, dates and buckets are the server's. Nothing here fills in, reorders or recalculates them.
import { sameMoney } from './redemption';
import { messageOf } from './responseUtils';

export const PERIODS = {
  week: { buckets: 7, title: 'Last 7 days', unit: 'day' },
  month: { buckets: 4, title: 'Last 4 weeks', unit: 'week' },
  year: { buckets: 12, title: 'Last 12 months', unit: 'month' },
};

const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const isAmount = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isCount = value => Number.isInteger(value) && value >= 0;
const isName = value => typeof value === 'string' && !!value.trim();

// The list when every row is usable, otherwise null. An empty list is a real answer.
const rowsOf = (list, valid) => (Array.isArray(list) && list.every(row => isObject(row) && valid(row)) ? list : null);

const unusable = () => Object.assign(new Error('Unusable statistics'), { code: 'INVALID_STATISTICS' });

// Returns the reply's data, with:
//   chartIssue    '' | 'UNREADABLE' (no usable bars) | 'MISMATCH' (totals and bars contradict each other)
//   revenueTrend, peakHours, topBarbers, rating   null when that part could not be read
// Throws when the reply is not a complete answer for this salon and period.
export function readSalonStatistics(body, { branchId, period }) {
  const data = body?.data;
  const summary = data?.summary;
  if (body?.success !== true || !isObject(data) || data.period !== period || !isObject(summary)) throw unusable();
  // Servers from before rc3 leave branchId out; the request itself was for this salon.
  if (data.branchId !== undefined && data.branchId !== branchId) throw unusable();
  if (!isAmount(summary.totalRevenue) || !isCount(summary.totalAppointments) || !isCount(summary.completedAppointments) ||
    summary.completedAppointments > summary.totalAppointments) throw unusable();

  const bars = rowsOf(data.revenueTrend, row => isName(row.label) && isAmount(row.revenue) && isCount(row.appointments));
  const trend = bars?.length === PERIODS[period]?.buckets ? bars : null;
  const sum = key => trend.reduce((total, row) => total + row[key], 0);
  const agrees = trend && sameMoney(sum('revenue'), summary.totalRevenue) &&
    sum('appointments') === summary.completedAppointments;

  const { rating } = data;
  return {
    ...data,
    revenueTrend: trend,
    chartIssue: !trend ? 'UNREADABLE' : agrees ? '' : 'MISMATCH',
    peakHours: rowsOf(data.peakHours, row => isName(row.label) && isCount(row.appointments)),
    topBarbers: rowsOf(data.topBarbers, row => isName(row.name) && isAmount(row.revenue) && isCount(row.appointments)),
    rating: isObject(rating) && isAmount(rating.average) && rating.average <= 5 && isCount(rating.count) ? rating : null,
  };
}

// What to tell the owner, and whether the salon itself was refused.
export function analyticsFailure(error) {
  const status = error?.response?.status;
  if (status === 403 || status === 404) {
    return { denied: true, title: 'This salon can\'t be opened', message: messageOf(error, 'You no longer have access to this salon\'s statistics.') };
  }
  const say = message => ({ denied: false, title: 'Couldn\'t load analytics', message });
  if (status === 401) return { ...say('Your session could not be confirmed. Try again, or sign in again.'), signedOut: true };
  if (error?.code === 'INVALID_STATISTICS') return say('The statistics we received were incomplete or not for this salon and period.');
  if (error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT') return say('The server took too long to answer.');
  if (status >= 500) return say('The server could not prepare these statistics. Try again in a moment.');
  if (status) return say(messageOf(error, 'Unable to load analytics.'));
  if (error?.isAxiosError) return say('No connection to Trimly. Check your internet and try again.');
  return say('Unable to load analytics.');
}

export function pkr(value) {
  const digits = Number.isInteger(value) ? 0 : 2;
  return `PKR ${value.toLocaleString('en-PK', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}
export const visits = count => `${count.toLocaleString('en-PK')} ${count === 1 ? 'visit' : 'visits'}`;

// Axis values from the top down, on round steps. Visits only ever get whole steps.
export function axisTicks(max, whole = false) {
  if (!(max > 0)) return [0];
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  let step = [1, 2, 2.5, 5, 10].map(n => n * power).find(n => n >= rough * 0.999999 && (!whole || Number.isInteger(n)));
  if (!step) step = 1;
  const count = Math.ceil(max / step - 1e-9);
  return Array.from({ length: count + 1 }, (_, i) => (count - i) * step);
}

// In full below 10,000, short from there: 7,500 / 20K / 1.5M.
export function axisLabel(value, top) {
  const short = (unit, suffix) => `${Number((value / unit).toFixed(2))}${suffix}`;
  if (value === 0) return '0';
  if (top >= 1000000) return short(1000000, 'M');
  if (top >= 10000) return short(1000, 'K');
  return Number(value.toFixed(2)).toLocaleString('en-PK');
}
