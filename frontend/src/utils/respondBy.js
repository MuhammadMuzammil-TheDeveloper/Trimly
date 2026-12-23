// An off-peak request has no short hold timer: the barber may answer until one hour before the visit.
// It is shown as a fixed time in Karachi, not as a countdown.
export const OFF_PEAK_ANSWER_BEFORE_MS = 60 * 60 * 1000;

const ZONE = 'Asia/Karachi';
const dayKey = ms => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(new Date(ms));

// "Today, 3:00 PM", "Tomorrow, 3:00 PM" or "Sat 26 Dec, 3:00 PM"; empty when the time is unknown.
export function respondByText(deadlineMs, nowMs = Date.now()) {
  if (!Number.isFinite(deadlineMs)) return '';
  const time = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hour: 'numeric', minute: '2-digit', hour12: true })
    .format(new Date(deadlineMs));
  const day = dayKey(deadlineMs);
  if (day === dayKey(nowMs)) return `Today, ${time}`;
  if (day === dayKey(nowMs + 86400000)) return `Tomorrow, ${time}`;
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, weekday: 'short', day: 'numeric', month: 'short' })
    .format(new Date(deadlineMs));
  return `${date}, ${time}`;
}

// The deadline of an off-peak request from its appointment start (a time in ms).
export const offPeakDeadlineFromStart = startMs =>
  Number.isFinite(startMs) ? startMs - OFF_PEAK_ANSWER_BEFORE_MS : NaN;
