// P4-36: reads GET /api/customer/me/recommendations for display.
// Ranking, groups, scores and reasons come from the server; nothing is re-ranked here.

const isId = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
const text = value => (typeof value === 'string' ? value.trim() : '');

export const GROUPS = [
  { key: 'available', title: 'Available' },
  { key: 'onBreak', title: 'On break' },
  { key: 'onLeave', title: 'On leave' },
];

// matchScore is 0-100 (the weighted score times 100), so a percentage is its real scale.
export const matchLabel = score =>
  (Number.isFinite(score) && score >= 0 && score <= 100 ? `${Math.round(score)}% match` : '');

export const ratingLabel = (avg, count) =>
  (Number.isFinite(avg) && avg > 0 && Number.isInteger(count) && count > 0
    ? `${avg.toFixed(1)} (${count} review${count === 1 ? '' : 's'})` : 'No reviews yet');

// What the customer can do with a barber in a given group. The server decides isBookable.
export function barberStatus(group, availability = {}) {
  const info = availability || {};
  if (group === 'onBreak') {
    return { bookable: false, canRemind: true, label: info.backAt ? `On break · back at ${info.backAt}` : 'On break' };
  }
  if (group === 'onLeave') {
    const back = info.backOn ? `Back ${info.backOn}${info.backAt ? ` at ${info.backAt}` : ''}` : 'Return date not set';
    const bookable = info.isBookable === true;
    return { bookable, canRemind: false, label: `On leave · ${back}${bookable ? ' · Book ahead' : ''}` };
  }
  const bookable = info.isBookable !== false;
  return {
    bookable,
    canRemind: false,
    label: !bookable ? 'Unavailable' : info.bookingFlow === 'OFF_PEAK' ? 'Off-peak · barber confirms later' : 'Available',
  };
}

const why = row => text(row?.whyRecommended);

function barberRow(row, group) {
  if (!isId(row?.barberId) || !isId(row?.salon?.salonId) || !text(row.name)) return null;
  return {
    key: row.barberId,
    barberId: row.barberId,
    name: text(row.name),
    photo: text(row.profilePhoto) || null,
    salonId: row.salon.salonId,
    salonName: text(row.salon.name),
    specialties: Array.isArray(row.specialties) ? row.specialties.filter(s => typeof s === 'string').slice(0, 2) : [],
    rating: ratingLabel(row.avgRating, row.ratingCount),
    match: matchLabel(row.matchScore),
    why: why(row),
    group,
    ...barberStatus(group, row.availability),
  };
}

function serviceRow(row) {
  if (!isId(row?.serviceId) || !isId(row?.salon?.salonId) || !text(row.name) ||
      !Number.isFinite(row.price) || row.price < 0) return null;
  return {
    key: row.serviceId,
    serviceId: row.serviceId,
    name: text(row.name),
    // The base price: booking totals do not apply service discounts.
    price: row.price,
    duration: Number.isInteger(row.durationMinutes) && row.durationMinutes > 0 ? row.durationMinutes : null,
    salonId: row.salon.salonId,
    salonName: text(row.salon.name),
    match: matchLabel(row.matchScore),
    why: why(row),
  };
}

function salonRow(row) {
  if (!isId(row?.salonId) || !text(row.name)) return null;
  return {
    key: row.salonId,
    salonId: row.salonId,
    name: text(row.name),
    place: [text(row.area), text(row.city)].filter(Boolean).join(', '),
    rating: ratingLabel(row.avgRating, row.ratingCount),
    match: matchLabel(row.matchScore),
    why: why(row),
  };
}

const rows = (list, make) => (Array.isArray(list) ? list.map(make).filter(Boolean) : []);

// null = nothing usable (the section is hidden).
export function recommendationView(data) {
  if (!data || typeof data !== 'object' || typeof data.meta?.isColdStart !== 'boolean') return null;
  const seen = new Set();
  const groups = GROUPS.map(({ key, title }) => ({
    key,
    title,
    items: rows(data.barberGroups?.[key], row => barberRow(row, key)).filter(row => {
      if (seen.has(row.barberId)) return false;
      seen.add(row.barberId);
      return true;
    }),
  })).filter(group => group.items.length);
  const services = rows(data.services, serviceRow);
  const salons = rows(data.salons, salonRow);
  if (!groups.length && !services.length && !salons.length) return null;
  const coldStart = data.meta.isColdStart;
  return {
    coldStart,
    title: coldStart ? 'Top rated' : 'Recommended for you',
    subtitle: coldStart
      ? 'Rated highly by customers. Book a visit and these will follow what you like.'
      : `Based on your ${data.meta.basedOnBookings || ''} past bookings.`.replace('  ', ' '),
    groups,
    services,
    salons,
  };
}
