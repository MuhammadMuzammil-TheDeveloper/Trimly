// Populated documents, scalar ids and missing values.
export function idOf(value) {
  if (typeof value === 'string') return value;
  const id = value?._id ?? value?.id;
  return typeof id === 'string' ? id : '';
}
export const accountOf = state => idOf(state?.user);

// Pakistan Standard Time (UTC+5).
const OFFSET = 5 * 60 * 60 * 1000;
export const karachiDate = (now = Date.now()) => new Date(now + OFFSET).toISOString().slice(0, 10);
export const karachiTime = (now = Date.now()) => new Date(now + OFFSET).toISOString().slice(11, 16);

export function time12(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value || ''));
  if (!match) return '';
  const hour = Number(match[1]);
  return `${hour % 12 || 12}:${match[2]} ${hour >= 12 ? 'PM' : 'AM'}`;
}
