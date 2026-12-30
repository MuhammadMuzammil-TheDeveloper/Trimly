// How the statistics screen writes its figures. Nothing here changes what the server calculated.
export const money = value => `Rs. ${Number(value || 0).toLocaleString('en-PK')}`;

export const visits = count => `${count || 0} ${count === 1 ? 'visit' : 'visits'}`;

export const shortAmount = value => (value >= 1000 ? `${Number((value / 1000).toFixed(1))}k` : String(value));

// The next tidy number above the tallest bar, for the top of the chart's scale.
export function niceCeiling(value) {
  if (!(value > 0)) return 1;
  const step = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 4, 5, 10].map(times => times * step).find(top => top >= value);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PKT_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// The days the earnings cover, in Pakistan time. The server's `to` also takes in tomorrow
// (for requests still waiting), while earnings and the chart stop a day earlier.
export function periodRange(from, to) {
  const start = new Date(new Date(from).getTime() + PKT_MS);
  const end = new Date(new Date(to).getTime() + PKT_MS - DAY_MS);
  if (!from || !to || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '';
  const day = date => `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
  const sameYear = start.getUTCFullYear() === end.getUTCFullYear();
  return `${day(start)}${sameYear ? '' : ` ${start.getUTCFullYear()}`} to ${day(end)} ${end.getUTCFullYear()}`;
}
