// P4-37: turns the server's suggested slots into rows the time grid can select.
// The order, density level and reason come from the server. A suggestion is only
// kept when the latest availability still lists that exact slot as free.

export const DENSITY = {
  LOW: { label: 'Quiet', tone: 'low' },
  MEDIUM: { label: 'Moderate', tone: 'medium' },
  HIGH: { label: 'Busy', tone: 'high' },
};
const STRATEGIES = ['BOOKING_DENSITY', 'NOT_ENOUGH_HISTORY'];

export const suggestionKey = (barberId, date, serviceIds) =>
  [barberId || '', date || '', [...(serviceIds || [])].sort().join(',')].join('|');

// A usable service ID: a plain non-empty token, never a list or a padded value.
const validService = id => typeof id === 'string' && /^[A-Za-z0-9_-]+$/.test(id);

// The service IDs as a sorted list, or null when any of them is malformed or repeated.
export function cleanServiceIds(ids) {
  if (!Array.isArray(ids) || !ids.length || !ids.every(validService)) return null;
  const sorted = [...ids].sort();
  return sorted.every((id, i) => i === 0 || id !== sorted[i - 1]) ? sorted : null;
}

// The reply must be for exactly the services asked about, in any order.
const sameServices = (returned, requested) => {
  const a = cleanServiceIds(returned);
  const b = cleanServiceIds(requested);
  return !!a && !!b && a.length === b.length && a.every((id, i) => id === b[i]);
};

// null = show nothing (wrong selection, unknown strategy or nothing to suggest).
export function suggestionView(data, slots, { barberId, date, serviceIds }) {
  if (!data || data.barberId !== barberId || data.date !== date || !sameServices(data.serviceIds, serviceIds) ||
      !STRATEGIES.includes(data.strategy) || !Array.isArray(data.suggestedSlots)) return null;
  const history = data.strategy === 'BOOKING_DENSITY';
  const free = new Map((slots || []).filter(slot => slot?.isAvailable === true)
    .map(slot => [`${slot.startTime}-${slot.endTime}`, slot]));
  const seen = new Set();
  const items = [];
  for (const row of data.suggestedSlots) {
    const key = `${row?.startTime}-${row?.endTime}`;
    const slot = free.get(key);
    if (!slot || seen.has(key)) continue;
    const level = history ? DENSITY[row.density?.level] : null;
    if (history && !level) continue;
    seen.add(key);
    items.push({
      key,
      slot,
      startTime: slot.startTime,
      endTime: slot.endTime,
      level: level?.label || null,
      tone: level?.tone || null,
      why: history && typeof row.whySuggested === 'string' ? row.whySuggested : '',
    });
  }
  if (!items.length) return null;
  return {
    history,
    title: history ? 'Quieter times' : 'Suggested times',
    subtitle: history
      ? `Based on this barber's bookings over the last ${Number(data.history?.weeksOfData) || 'few'} weeks.`
      : 'Not enough booking history yet. These are the earliest free times.',
    items,
  };
}
