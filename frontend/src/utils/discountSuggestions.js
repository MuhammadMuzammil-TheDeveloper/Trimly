// P4-39: display helpers for the owner's discount suggestions.
// Occupancy, threshold and the suggested percentage come from the server.

export const STATUS_TEXT = {
  PENDING: 'Waiting for your decision',
  ACCEPTED: 'Applied',
  IGNORED: 'Ignored',
  EXPIRED: 'No longer quiet',
};

// "2026-12-19" -> "Sat 19 Dec" (the date is a calendar day, not a moment).
export function dayLabel(date) {
  const value = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(value.getTime())) return date;
  return value.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export const hours = minutes => {
  if (!Number.isFinite(minutes) || minutes < 0) return '';
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
};

// Bar width and threshold mark, both clamped to 0-100 for drawing only.
export const barPercent = value => Math.max(0, Math.min(100, Number(value) || 0));

// Whole numbers 1-70, the range the server accepts.
export function readDiscount(text) {
  const value = String(text ?? '').trim();
  if (!/^\d{1,2}$/.test(value)) return { error: 'Enter a whole number from 1 to 70.' };
  const number = Number(value);
  if (number < 1 || number > 70) return { error: 'Enter a whole number from 1 to 70.' };
  return { value: number };
}

const CONFLICT = ['SUGGESTION_ALREADY_DECIDED', 'SUGGESTION_EXPIRED', 'SUGGESTION_NOT_FOUND'];

// What to tell the owner after a failed decision, and whether the list must be read again.
export function decisionFailure(error) {
  const status = error?.response?.status;
  const code = error?.response?.data?.error?.code;
  const message = error?.response?.data?.error?.message;
  if (!error?.response) {
    return { reload: true, text: 'We could not confirm the decision. The list has been refreshed; check it before trying again.' };
  }
  if (CONFLICT.includes(code) || status === 409) {
    return { reload: true, text: message || 'This suggestion was already decided. Showing the latest state.' };
  }
  if (code === 'INVALID_SERVICE') return { reload: false, text: message || 'One or more services do not belong to this salon.' };
  if (status === 403) return { reload: false, text: message || 'You do not own this salon.' };
  if (status === 429) return { reload: false, text: 'Too many requests. Please wait a moment and try again.' };
  return { reload: status >= 500, text: message || error?.message || 'Unable to save. Please retry.' };
}
