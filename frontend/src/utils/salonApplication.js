// Pure helpers for the owner salon application: statuses, validation, map pin,
// weekly hours and the allow-listed request body. No network, no storage.

export const STATUS = {
  DRAFT: 'DRAFT', PENDING: 'PENDING', REJECTED: 'REJECTED', APPROVED: 'APPROVED', UNKNOWN: 'UNKNOWN',
};
export const statusOfApplication = raw => {
  const value = String(raw?.approvalStatus ?? raw?.status ?? '').toUpperCase();
  return STATUS[value] && value !== 'UNKNOWN' ? value : STATUS.UNKNOWN;
};

export const SALON_TYPES = [
  { value: 'MEN', label: 'Men', icon: 'man-outline' },
  { value: 'WOMEN', label: 'Women', icon: 'woman-outline' },
  { value: 'UNISEX', label: 'Unisex', icon: 'people-outline' },
];
export const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
export const DAY_LABEL = { MONDAY: 'Mon', TUESDAY: 'Tue', WEDNESDAY: 'Wed', THURSDAY: 'Thu',
  FRIDAY: 'Fri', SATURDAY: 'Sat', SUNDAY: 'Sun' };
// Offered as an explicit choice only; never filled in for the owner.
export const DEFAULT_CITY = 'Karachi';
export const STEPS = ['Brand', 'Location', 'Photos', 'Review'];
export const MAX_GALLERY = 8;
export const MAX_AMENITIES = 20;

const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;
export const pad = value => (/^\d:/.test(value) ? '0' + value : value);
export const minutes = value => {
  const match = TIME.test(String(value || '')) ? String(value).split(':') : null;
  return match ? Number(match[0]) * 60 + Number(match[1]) : null;
};

import { accountOf } from './bookingUtils';

// ---- map pin: GeoJSON order is [longitude, latitude] ----
export const toPoint = (longitude, latitude) => {
  const lng = Number(longitude);
  const lat = Number(latitude);
  if (longitude === '' || latitude === '' || longitude == null || latitude == null) return null;
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  if (lng < -180 || lng > 180 || lat < -90 || lat > 90) return null;
  return { type: 'Point', coordinates: [lng, lat] };
};
export const pointOf = value =>
  value?.type === 'Point' && Array.isArray(value.coordinates) && value.coordinates.length === 2
    ? toPoint(value.coordinates[0], value.coordinates[1]) : null;
export const pinText = point => point ? `${point.coordinates[1].toFixed(5)}, ${point.coordinates[0].toFixed(5)}` : '';

// ---- weekly hours: one entry per day the owner has decided ----
// values.hours = { MONDAY: { isClosed, openTime, closeTime } | undefined, ... }
export const hoursToList = hours => DAYS.filter(day => hours?.[day]).map(day => {
  const entry = hours[day];
  return entry.isClosed ? { dayOfWeek: day, isClosed: true }
    : { dayOfWeek: day, openTime: pad(entry.openTime), closeTime: pad(entry.closeTime), isClosed: false };
});
export const hoursFromList = list => {
  const hours = {};
  (Array.isArray(list) ? list : []).forEach(item => {
    if (!DAYS.includes(item?.dayOfWeek) || hours[item.dayOfWeek]) return;
    hours[item.dayOfWeek] = item.isClosed ? { isClosed: true }
      : { isClosed: false, openTime: item.openTime || '', closeTime: item.closeTime || '' };
  });
  return hours;
};
export const copyDay = (hours, from, targets) => {
  const source = hours?.[from];
  if (!source) return hours;
  const next = { ...hours };
  targets.forEach(day => { next[day] = { ...source }; });
  return next;
};

// ---- amenities: up to 20 unique trimmed strings of 1-40 characters ----
export const cleanAmenities = list => {
  const out = [];
  (Array.isArray(list) ? list : []).forEach(item => {
    const value = String(item ?? '').trim();
    if (value && value.length <= 40 && !out.some(x => x.toLowerCase() === value.toLowerCase())) out.push(value);
  });
  return out.slice(0, MAX_AMENITIES);
};
export const amenityProblem = (list, entry) => {
  const value = String(entry ?? '').trim();
  if (!value) return 'Type an amenity first.';
  if (value.length > 40) return 'Keep each amenity under 40 characters.';
  if ((list || []).some(x => String(x).toLowerCase() === value.toLowerCase())) return 'That amenity is already listed.';
  if ((list || []).length >= MAX_AMENITIES) return 'You can list up to 20 amenities.';
  return '';
};

// ---- form values ----
export const emptyValues = () => ({
  name: '', businessPhone: '', salonType: '', description: '',
  city: '', area: '', address: '', location: null, hours: {}, amenities: [],
});

export const valuesFromApplication = app => ({
  ...emptyValues(),
  name: app?.name || '',
  businessPhone: app?.businessPhone || '',
  salonType: app?.salonType || '',
  description: app?.description || '',
  city: app?.city || '',
  area: app?.area || '',
  address: app?.address || '',
  location: pointOf(app?.location),
  hours: hoursFromList(app?.openingHours),
  amenities: cleanAmenities(app?.amenities),
});

// The salon API: 11 digits starting with 0, kept as a string (leading zero preserved).
export const PHONE = /^0\d{10}$/;

const STEP_FIELDS = { 1: ['name', 'businessPhone', 'salonType', 'description'],
  2: ['city', 'area', 'address', 'location', 'hours'], 3: ['photo', 'amenities'] };
export const fieldsOfStep = step => STEP_FIELDS[step] || [];

export function validate(values, { hasPhoto = false } = {}) {
  const errors = {};
  const len = key => (values[key] || '').trim().length;
  if (len('name') < 3 || len('name') > 100) errors.name = 'Enter the salon name (3–100 characters).';
  const phone = (values.businessPhone || '').trim();
  if (phone && !PHONE.test(phone)) errors.businessPhone = 'Use 11 digits starting with 0, for example 03001234567.';
  if (values.salonType && !SALON_TYPES.some(type => type.value === values.salonType)) errors.salonType = 'Choose Men, Women or Unisex.';
  if ((values.description || '').trim().length > 1000) errors.description = 'Keep the description under 1000 characters.';

  if (len('city') < 2 || len('city') > 100) errors.city = 'Enter the city (2–100 characters).';
  if (len('area') < 2 || len('area') > 100) errors.area = 'Enter the area (2–100 characters).';
  if (len('address') < 5 || len('address') > 300) errors.address = 'Enter the full street address (5–300 characters).';
  if (!pointOf(values.location)) errors.location = 'Drop a pin on the map at your salon.';

  const hours = values.hours || {};
  // Opening hours are optional; only the days that are set are checked.
  const bad = DAYS.filter(day => hours[day]).find(day => {
    const entry = hours[day];
    if (entry.isClosed) return false;
    const open = minutes(entry.openTime);
    const close = minutes(entry.closeTime);
    return open == null || close == null || close <= open;
  });
  if (bad) errors.hours = `${DAY_LABEL[bad]}: closing time must be after opening time.`;

  const amenities = values.amenities || [];
  if (amenities.length > MAX_AMENITIES || cleanAmenities(amenities).length !== amenities.length) errors.amenities = 'Amenities: up to 20 unique entries of 1–40 characters.';

  if (!hasPhoto) errors.photo = 'Add a storefront photo.';
  return errors;
}

export const stepOfError = errors => {
  for (const step of [1, 2, 3]) if (fieldsOfStep(step).some(field => errors[field])) return step;
  return 0;
};

const REQUIRED_TEXT = ['name', 'address', 'area', 'city'];
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);

// The PATCH body: only what differs from the last confirmed server state, as allow-listed
// fields. A deliberate clear is sent as the API documents it (null, '' or []); an unset
// field is omitted. A required text field is never sent blank. A draft may be incomplete.
export function payloadOf(values, saved = null) {
  const before = saved || emptyValues();
  const body = {};
  REQUIRED_TEXT.forEach(key => {
    const now = (values[key] || '').trim();
    if (now && now !== (before[key] || '').trim()) body[key] = now;
  });
  const phone = (values.businessPhone || '').trim();
  const phoneBefore = (before.businessPhone || '').trim();
  if (phone !== phoneBefore && (phone || phoneBefore)) body.businessPhone = phone || null;
  const type = SALON_TYPES.some(t => t.value === values.salonType) ? values.salonType : '';
  if (type !== (before.salonType || '')) body.salonType = type || null;
  const description = (values.description || '').trim();
  if (description !== (before.description || '').trim()) body.description = description;
  const point = pointOf(values.location);
  if (!same(point, pointOf(before.location))) body.location = point;
  const list = hoursToList(values.hours);
  if (!same(list, hoursToList(before.hours))) body.openingHours = list;
  const amenities = cleanAmenities(values.amenities);
  if (!same(amenities, cleanAmenities(before.amenities))) body.amenities = amenities;
  return body;
}

export const changedKeys = (values, saved) => Object.keys(payloadOf(values, saved));

// Required text the owner blanked although the server holds a value: it cannot be cleared,
// so it is never sent and the screen restores the saved value.
export const blockedKeys = (values, saved) => REQUIRED_TEXT.filter(key =>
  !(values[key] || '').trim() && (saved?.[key] || '').trim());

export function firstIncompleteStep(values, hasPhoto) {
  const errors = validate(values, { hasPhoto });
  return stepOfError(errors) || 4;
}

export const time12 = value => {
  const total = minutes(value);
  if (total == null) return 'Set time';
  const hour = Math.floor(total / 60);
  return `${hour % 12 || 12}:${String(total % 60).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
};
export const TIME_SLOTS = Array.from({ length: 96 }, (_, index) =>
  `${String(Math.floor(index / 4)).padStart(2, '0')}:${String((index % 4) * 15).padStart(2, '0')}`);

// ---- photo: JPEG, PNG or WebP, at most 5 MiB (5,242,880 bytes) ----
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const EXT_TYPE = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const TYPE_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
// The type the file really is, as reported by the picker or its extension. Never guessed upward.
export const photoMime = asset => {
  const declared = String(asset?.mimeType || '').toLowerCase();
  if (declared) return declared === 'image/jpg' ? 'image/jpeg' : declared;
  const ext = String(asset?.fileName || asset?.uri || '').split('?')[0].split('.').pop().toLowerCase();
  return EXT_TYPE[ext] || '';
};
// A name whose extension agrees with the real type, so nothing is relabelled.
export const photoName = asset => `photo.${TYPE_EXT[photoMime(asset)] || 'jpg'}`;
export function photoProblem(asset) {
  if (!asset?.uri) return 'No photo was selected.';
  if (!PHOTO_TYPES.includes(photoMime(asset))) return 'Use a JPEG, PNG or WebP photo.';
  const size = Number(asset.fileSize);
  if (Number.isFinite(size) && size > MAX_PHOTO_BYTES) return 'This photo is too large. Choose one under 5 MB.';
  return '';
}

// Photos from an application's photos[] array, by purpose (never by position).
const ASSET_ID = /^[0-9a-f]{24}$/i;
export function parsePhotos(list) {
  const out = { storefront: null, cover: null, gallery: [] };
  (Array.isArray(list) ? list : []).forEach(item => {
    const assetId = String(item?.assetId || '');
    if (!ASSET_ID.test(assetId)) return;
    const purpose = String(item.purpose || '').toUpperCase();
    const url = typeof item.url === 'string' && /^https:\/\//.test(item.url) ? item.url : '';
    if (purpose === 'STOREFRONT') { if (item.isPrivate === true && !out.storefront) out.storefront = { assetId }; }
    else if (purpose === 'COVER') { if (!out.cover) out.cover = { assetId, url }; }
    else if (purpose === 'GALLERY') out.gallery.push({ assetId, url });
  });
  return out;
}
// A masked CNIC such as *****-*******-1; anything else (including a raw number) is ignored.
export const maskedCnic = value => (/^\*{5}-\*{7}-\d$/.test(String(value || '')) ? String(value) : '');

// Backend error details -> the step that can fix each missing item.
const STEP_OF_MISSING = { name: 1, businessPhone: 1, salonType: 1, description: 1, address: 2, area: 2, city: 2,
  location: 2, openingHours: 2, storefrontPhoto: 3, amenities: 3 };
export const stepOfMissing = list => {
  const steps = (list || []).map(key => (key === 'ownerCnic' ? 4 : STEP_OF_MISSING[key] || 0)).filter(Boolean);
  return steps.length ? Math.min(...steps) : 0;
};

// A row of GET /api/owner/salons may run branch-scoped requests only when it explicitly says
// APPROVED. Rows with no status are not trusted until that endpoint is verified approved-only.
export const isOperatingSalon = row => {
  const id = typeof row?._id === 'string' ? row._id : '';
  const status = String(row?.approvalStatus ?? '').toUpperCase();
  return !!id && status === 'APPROVED' && row.isDeleted !== true && !row.deletedAt;
};

// Which owner experience to show: 'loading' | 'operating' | 'onboarding' | 'error'.
// A failed or unfinished answer is never "no salons". `previous` is the last confirmed mode:
// it survives a transient failure, but never a successful answer or an explicit denial.
export function ownerAccess(salons, applications, previous = '') {
  const rows = Array.isArray(salons.salons) ? salons.salons.filter(isOperatingSalon) : [];
  if (salons.loaded) {
    if (rows.length > 0) return 'operating';                 // even if applications failed
    if (applications.loaded) return 'onboarding';            // a successful, confirmed empty list
    if (previous === 'onboarding') return 'onboarding';
    return applications.error ? 'error' : 'loading';
  }
  if (salons.error) return salons.errorKind === 'denied' ? 'error' : previous || 'error';
  return previous || 'loading';
}

// What the owner can do with an application from the list.
export function nextAction(app) {
  switch (app?.status) {
    case STATUS.DRAFT: return { kind: 'continue', label: 'Continue registration' };
    case STATUS.REJECTED: return { kind: 'continue', label: 'Edit & resubmit' };
    case STATUS.PENDING: return { kind: 'refresh', label: 'Refresh status' };
    case STATUS.APPROVED: return { kind: 'open', label: 'Open salon' };
    default: return { kind: 'retry', label: 'Retry' };
  }
}

// True only while the form is open and the same signed-in owner who started the action is
// still signed in. Works for logins that expose id or _id; an empty account is never "here".
export const accountStillHere = (getAuthState, mountedRef) => at =>
  !!at && !!mountedRef?.current && accountOf(getAuthState()) === at;

// A MapLibre press event carries lngLat as [longitude, latitude].
export function pointFromMapEvent(event) {
  const at = event?.nativeEvent?.lngLat ?? event?.lngLat;
  if (Array.isArray(at)) return toPoint(at[0], at[1]);
  return toPoint(at?.lng ?? at?.longitude, at?.lat ?? at?.latitude);
}

// ---- recovery of a create whose reply was lost ----
const VALUE_KEYS = Object.keys(emptyValues());
const sameValue = (key, a, b) => {
  if (key === 'hours') return JSON.stringify(hoursToList(a)) === JSON.stringify(hoursToList(b));
  if (key === 'amenities') return JSON.stringify(cleanAmenities(a)) === JSON.stringify(cleanAmenities(b));
  if (key === 'location') return JSON.stringify(a || null) === JSON.stringify(b || null);
  return String(a ?? '').trim() === String(b ?? '').trim();
};

// Three-way merge. `original` is what this form sent, `local` what the owner has now and
// `server` what a replay returned (it may include changes made elsewhere since). A field the owner
// did not touch takes the server value; an owner edit survives; a field changed differently on both
// sides is a conflict (the local value is kept in `merged` until the owner chooses).
export function reconcileRecovery({ original, local, server }) {
  const merged = { ...server };
  const conflicts = [];
  VALUE_KEYS.forEach(key => {
    if (sameValue(key, local[key], original[key])) { merged[key] = server[key]; return; }
    merged[key] = local[key];
    if (!sameValue(key, server[key], original[key]) && !sameValue(key, local[key], server[key])) conflicts.push(key);
  });
  return { merged, saved: server, conflicts };
}

// The owner's choice on a conflict. `merged` is the three-way result (untouched fields from the server,
// the owner's own edits on top); `conflicts` lists fields changed differently on both sides.
// Keep mine: the merged values stand and the baseline is the server copy, so only the owner's
// differences are ever sent. Use the saved version: only the conflicting fields return to the
// server's value; the owner's other edits stay. Values and baseline always move together.
export function chooseVersion({ keepMine, merged, conflicts = [], server }) {
  if (keepMine) return { values: merged, saved: server };
  return { values: { ...merged, ...Object.fromEntries(conflicts.map(key => [key, server[key]])) }, saved: server };
}

// Saves the form: creates the draft on first use, recovers an unconfirmed create of this same form, or
// patches what changed since the server copy. `attempt` is { formId, original, discardId } kept by the form.
// `expectId` is the application this form owns ('' until its own create is confirmed): if another is open,
// or live() says the form or owner is gone, nothing is written. Never writes to a record that is not
// editable, never sends a field the owner did not change, and never saves over a conflict.
export async function persistForm({ store, snapshot, saved, attempt, expectId = '', live = () => true, onDraftReady }) {
  const api = store.getState();
  const out = { app: api.current, values: snapshot, saved, conflicts: [], conflicted: false, locked: false, aborted: false, created: false };
  if (!live() || (api.current?.id || '') !== expectId) return { ...out, aborted: true };   // another application is open now

  // One patch. A stale revision has already loaded the server copy into store.conflict: merge it with
  // the owner's edits against the last confirmed baseline, update values and baseline together, and wait.
  const patch = async (body, id, base, local) => {
    try {
      const app = await store.getState().save(body, id);
      return { ...out, app, values: local, saved: valuesFromApplication(app) };
    } catch (error) {
      const seen = store.getState().conflict;
      if (!seen || seen.id !== id) throw error;
      const server = valuesFromApplication(seen);
      const merge = reconcileRecovery({ original: base, local, server });
      return { ...out, app: seen, values: merge.merged, saved: server, conflicts: merge.conflicts, conflicted: true };
    }
  };

  if (api.current) {
    const body = payloadOf(snapshot, saved);
    if (!Object.keys(body).length) return out;
    return patch(body, expectId, saved, snapshot);
  }
  const retry = !!attempt.original;
  if (!attempt.original) attempt.original = snapshot;
  const discardId = attempt.discardId || null;
  attempt.discardId = null;                          // the decision is spent as the new attempt starts
  let made;
  try {
    made = await api.begin(payloadOf(snapshot), { formId: attempt.formId, discardId });
  } catch (error) {
    if (!error?.unconfirmed) attempt.original = null;
    throw error;
  }
  if (!made || !live()) return { ...out, aborted: true };
  const original = attempt.original;
  attempt.original = null;
  const server = valuesFromApplication(made);
  const base = { ...out, app: made, created: true, saved: server };
  if (made.status !== STATUS.DRAFT) return { ...base, values: server, locked: true };   // in review, approved or rejected: no write
  // The draft already exists even if the next update fails. Bind it before the
  // PATCH so Continue can retry only the owner's edits against this revision.
  const saveDraftEdits = async (changes, edits) => {
    if (!live() || store.getState().current?.id !== made.id) return { ...base, aborted: true };
    onDraftReady?.(made.id, server, edits);
    return { ...await patch(changes, made.id, server, edits), created: true };
  };
  if (!retry) {
    const rest = payloadOf(snapshot, server);
    if (!Object.keys(rest).length) return base;
    return saveDraftEdits(rest, snapshot);
  }
  const merge = reconcileRecovery({ original, local: snapshot, server });
  if (merge.conflicts.length) {
    store.setState({ conflict: made, conflictFailed: false });
    return { ...base, values: merge.merged, conflicts: merge.conflicts, conflicted: true };
  }
  const rest = payloadOf(merge.merged, server);
  if (!Object.keys(rest).length) return { ...base, values: merge.merged };
  return saveDraftEdits(rest, merge.merged);
}

// ---- My salons list ----
export const UNFINISHED_LIMIT = 10;   // DRAFT + PENDING + REJECTED per owner

export function listChoices(items, hasAccess = false) {
  const rows = Array.isArray(items) ? items : [];
  const draft = rows.find(item => item.status === STATUS.DRAFT) || null;
  const unfinished = rows.filter(item => [STATUS.DRAFT, STATUS.PENDING, STATUS.REJECTED].includes(item.status)).length;
  return { draft, unfinished, atLimit: unfinished >= UNFINISHED_LIMIT,
    label: draft ? 'Continue your draft' : (hasAccess || rows.length) ? 'Add another salon' : 'Register your salon' };
}

// Photo and CNIC claims come only from a loaded detail; a summary says only what it knows.
export function progressLine(app, labelOf = String) {
  if (app?.status !== STATUS.DRAFT) return '';
  if (app.detail) {
    if (app.missingFields?.length) return 'Saved progress. Still needed: ' + app.missingFields.map(labelOf).join(', ') + '.';
    return app.canSubmit === false ? 'Saved progress.' : 'Saved progress. Ready to submit.';
  }
  return app.canSubmit === true ? 'Saved progress. Ready to submit.' : 'Saved progress.';
}
