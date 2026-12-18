import api from './api';
import { request } from './apiRequest';
import { idOf } from '../utils/bookingUtils';
import { messageOf } from '../utils/responseUtils';
import {
  PHOTO_TYPES, STATUS, maskedCnic, parsePhotos, photoMime, photoName, statusOfApplication,
} from '../utils/salonApplication';

// The one place that knows the application API (backend: SALON_REGISTRATION_BACKEND_GUIDE.md).
// An application id is the branch id. Paths are relative to /api/owner:
//   GET/POST salon-applications            GET/PATCH salon-applications/:id
//   POST salon-applications/:id/photos     DELETE salon-applications/:id/photos/:assetId
//   GET  salon-applications/:id/photos/:assetId/content     POST salon-applications/:id/submit
const BASE = 'owner/salon-applications';
const ASSET_ID = /^[0-9a-f]{24}$/i;

// A server record becomes one stable shape. Private photos are only ever reported by asset
// id (their bytes come from the protected content route); a raw CNIC is never kept.
export function normalizeApplication(raw) {
  const id = idOf(raw);
  if (!raw || typeof raw !== 'object' || !id) throw new Error('Unexpected response. Please refresh.');
  // photos[] is authoritative when present, even when empty; a summary omits it (unknown).
  const photosKnown = Array.isArray(raw.photos);
  const photos = parsePhotos(raw.photos);
  const detail = photosKnown || 'ownerCnic' in raw;
  const masked = maskedCnic(raw.ownerCnic);
  return {
    id,
    branchId: idOf(raw.branchId) || '',
    status: statusOfApplication(raw),
    revision: Number.isInteger(raw.revision) ? raw.revision : null,
    detail, photosKnown,
    name: raw.name || '', businessPhone: raw.businessPhone == null ? '' : String(raw.businessPhone),
    salonType: String(raw.salonType || '').toUpperCase(), description: raw.description || '',
    address: raw.address || '', area: raw.area || '', city: raw.city || '',
    location: raw.location || null, openingHours: Array.isArray(raw.openingHours) ? raw.openingHours : [],
    amenities: Array.isArray(raw.amenities) ? raw.amenities.map(String) : [],
    photos: photosKnown ? photos : null,
    hasStorefront: photosKnown ? !!photos.storefront : false,
    storefrontAssetId: photos.storefront?.assetId || '',
    // Unknown in a summary; confirmed on detail. Only a valid masked value is shown.
    cnicKnown: detail, cnicOnFile: !!masked, cnicMasked: masked,
    rejectionReason: typeof raw.rejectionReason === 'string' && raw.rejectionReason.trim() ? raw.rejectionReason : '',
    missingFields: Array.isArray(raw.missingFields) ? raw.missingFields.map(String) : [],
    submittedAt: raw.submittedAt || '', updatedAt: raw.updatedAt || '',
    // true / false as the server says; null when it did not say (absent is not a denial).
    canEdit: typeof raw.canEdit === 'boolean' ? raw.canEdit : null,
    canSubmit: typeof raw.canSubmit === 'boolean' ? raw.canSubmit : null,
    requestKey: String(raw.clientRequestKey ?? raw.requestKey ?? raw.idempotencyKey ?? ''),
  };
}

// Only these editable fields ever leave the app, whatever a caller passes in. null, '' and []
// are kept: they are how a field is deliberately cleared.
export const ALLOWED_FIELDS = ['name', 'businessPhone', 'salonType', 'description', 'address', 'area', 'city',
  'location', 'openingHours', 'amenities'];
const pick = fields => Object.fromEntries(Object.entries(fields || {}).filter(([key]) => ALLOWED_FIELDS.includes(key)));

const listOf = data => {
  const rows = Array.isArray(data) ? data : data?.applications ?? data?.items;
  if (!Array.isArray(rows)) throw new Error('Unexpected response. Please refresh.');
  return rows;
};

// Field errors the server names, as { field: message }.
export function fieldErrorsOf(error) {
  const body = error?.response?.data?.error;
  const source = body?.fields ?? body?.details ?? body?.errors ?? error?.response?.data?.errors;
  const out = {};
  if (Array.isArray(source)) {
    source.forEach(item => {
      const key = item?.field || item?.path || item?.key;
      if (key && item?.message) out[String(key).split('.')[0]] = item.message;
    });
  } else if (source && typeof source === 'object') {
    Object.keys(source).forEach(key => { if (typeof source[key] === 'string') out[key] = source[key]; });
  }
  return out;
}
export const missingOf = error => {
  const list = error?.response?.data?.error?.details?.missingFields;
  return Array.isArray(list) ? list.map(String) : [];
};
const codeOf = error => String(error?.response?.data?.error?.code || '');

// What went wrong, so screens react without reading raw errors. 409 is not always "stale".
export function classify(error) {
  const status = error?.response?.status;
  const code = codeOf(error);
  if (!error?.response) return error?.isAxiosError || /timeout|network|abort/i.test(String(error?.message))
    ? 'NETWORK' : 'INVALID';
  const byCode = {
    STALE_REVISION: 'STALE', APPLICATION_LOCKED: 'LOCKED', INVALID_STATE: 'INVALID_STATE', GALLERY_FULL: 'GALLERY_FULL',
    TOO_MANY_APPLICATIONS: 'TOO_MANY', PHONE_NOT_VERIFIED: 'PHONE', BRANCH_NOT_APPROVED: 'BRANCH_NOT_APPROVED',
    FILE_TOO_LARGE: 'TOO_LARGE', UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED', MEDIA_NOT_CONFIGURED: 'STORAGE',
    PHOTO_UNAVAILABLE: 'STORAGE', UPLOAD_FAILED: 'STORAGE', MISSING_FIELDS: 'MISSING_FIELDS', VALIDATION_ERROR: 'VALIDATION',
    APPLICATION_NOT_FOUND: 'MISSING', PHOTO_NOT_FOUND: 'MISSING', SELF_APPROVAL_FORBIDDEN: 'FORBIDDEN',
    TOO_MANY_FILES: 'UNSUPPORTED', PHOTO_REQUIRED: 'VALIDATION',
  };
  if (byCode[code]) return byCode[code];
  if (status === 401) return 'SESSION';
  if (status === 403) return /SUSPEND|DISABLED|RESTRICT/.test(code) ? 'ACCOUNT' : 'FORBIDDEN';
  if (status === 404) return 'MISSING';
  if (status === 409) return 'CONFLICT';
  if (status === 413) return 'TOO_LARGE';
  if (status === 415) return 'UNSUPPORTED';
  if (status === 400 || status === 422) return 'VALIDATION';
  if (status >= 500) return 'SERVER';
  return 'INVALID';
}
// Writes with no answer: the server may or may not have acted.
export const isAmbiguous = error => classify(error) === 'NETWORK' || classify(error) === 'SERVER';

const MISSING_LABEL = { name: 'salon name', address: 'address', area: 'area', city: 'city', location: 'map pin',
  storefrontPhoto: 'storefront photo', ownerCnic: 'CNIC on your account' };
export const labelOfMissing = key => MISSING_LABEL[key] || key;

const MESSAGES = {
  NETWORK: 'No answer from the server. Your changes are kept here — check your connection and retry.',
  SESSION: 'Your session expired. Please sign in again.',
  PHONE: 'Your phone number must be verified before you can apply.',
  ACCOUNT: 'This account cannot register a salon right now. Contact support.',
  FORBIDDEN: 'You are not allowed to do this.',
  MISSING: 'This application or photo could not be found.',
  STALE: 'This application changed elsewhere.',
  LOCKED: 'This application is under review or approved, so it cannot be changed now.',
  INVALID_STATE: 'This application is not in a state that allows that.',
  GALLERY_FULL: 'The gallery is full (8 photos). Remove one first.',
  TOO_MANY: 'You already have the maximum number of unfinished applications. Continue or finish one of them first.',
  TOO_LARGE: 'This photo is too large. Choose one under 5 MB.',
  UNSUPPORTED: 'Use a single JPEG, PNG or WebP photo.',
  STORAGE: 'Photo storage is unavailable right now. Your details are saved; try the photo again later.',
  BRANCH_NOT_APPROVED: 'This salon is not approved yet.',
  SERVER: 'The server had a problem. Nothing was lost here; try again shortly.',
  CONFLICT: 'The server could not apply that change right now. Reload and try again.',
};
export const applicationMessage = (error, fallback) => {
  const kind = classify(error);
  if (kind === 'MISSING_FIELDS') {
    const list = missingOf(error);
    return list.length ? 'Still needed: ' + list.map(labelOfMissing).join(', ') + '.'
      : messageOf(error, 'Some required details are missing.');
  }
  if (MESSAGES[kind]) return MESSAGES[kind];
  return messageOf(error, fallback || 'Something went wrong. Please try again.');
};

const bytesToBase64 = bytes => {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
};

const service = {
  // The owner route returns the whole list; further pages are read only if the server says so.
  async list(token) {
    const first = await request(token, 'GET', BASE);
    const rows = [...listOf(first)];
    const pages = Number(first?.totalPages ?? first?.pagination?.totalPages ?? 1);
    for (let page = 2; page <= Math.min(pages, 10); page += 1) {
      rows.push(...listOf(await request(token, 'GET', BASE, { page })));
    }
    return rows.map(normalizeApplication);
  },
  async create(token, fields, key) {
    return normalizeApplication(await request(token, 'POST', BASE, pick(fields), key));
  },
  async get(token, id) {
    const app = normalizeApplication(await request(token, 'GET', `${BASE}/${id}`));
    if (app.id !== id) throw new Error('The server answered for a different application.');
    return app;
  },
  async save(token, id, revision, fields) {
    const body = pick(fields);
    if (!Object.keys(body).length) throw new Error('Nothing to save.');   // never a revision-only PATCH
    return normalizeApplication(await request(token, 'PATCH', `${BASE}/${id}`, { revision, ...body }));
  },
  async submit(token, id, revision) {
    return normalizeApplication(await request(token, 'POST', `${BASE}/${id}/submit`, { revision }));
  },
  // One real file per request. The reply must name this application, this purpose, a stored
  // asset that the returned application really lists, and a newer revision.
  async uploadPhoto(token, id, { asset, purpose, revision }) {
    if (!token) throw new Error('Your session has expired.');
    const type = photoMime(asset);
    if (!PHOTO_TYPES.includes(type)) throw Object.assign(new Error('Use a JPEG, PNG or WebP photo.'), { unsupported: true });
    const form = new FormData();
    form.append('photo', { uri: asset.uri, name: photoName(asset), type });
    form.append('purpose', purpose);
    form.append('revision', String(revision));
    const response = await api.post(`/api/${BASE}/${id}/photos`, form, {
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'multipart/form-data' },
    });
    const body = response.data;
    if (!body?.success || !body.data) throw new Error(body?.error?.message || 'The server did not confirm the upload.');
    const unconfirmed = why => Object.assign(new Error(why), { unconfirmed: true });
    const photo = body.data.photo;
    if (!photo || !ASSET_ID.test(String(photo.assetId || ''))) throw unconfirmed('The server did not name the stored photo.');
    if (String(photo.purpose || '').toUpperCase() !== purpose) throw unconfirmed('The server saved the photo for a different purpose.');
    const app = normalizeApplication(body.data.application);
    if (app.id !== id) throw unconfirmed('The server answered for a different application.');
    const listed = (app.photos && (purpose === 'STOREFRONT' ? [app.photos.storefront]
      : purpose === 'COVER' ? [app.photos.cover] : app.photos.gallery)) || [];
    if (!listed.some(item => item?.assetId === photo.assetId)) throw unconfirmed('The saved photo is not on the application.');
    if (!(Number.isInteger(app.revision) && app.revision > revision)) throw unconfirmed('The server did not advance the application.');
    return { photo: { assetId: photo.assetId, purpose, isPrivate: photo.isPrivate === true }, application: app };
  },
  async removePhoto(token, id, assetId, revision) {
    if (!ASSET_ID.test(String(assetId || ''))) throw new Error('Unknown photo.');
    return normalizeApplication(await request(token, 'DELETE', `${BASE}/${id}/photos/${assetId}`, { revision }));
  },
  // Protected bytes for the preview, fetched with the app's own authenticated client and
  // handed back as a data URI held only in memory. The token never goes into a URL.
  async photoContent(token, id, assetId) {
    if (!token) throw new Error('Your session has expired.');
    if (!ASSET_ID.test(String(assetId || ''))) throw new Error('Unknown photo.');
    const response = await api.get(`/api/${BASE}/${id}/photos/${assetId}/content`, {
      headers: { Authorization: 'Bearer ' + token }, responseType: 'arraybuffer',
    });
    const type = String(response.headers?.['content-type'] || '').split(';')[0].toLowerCase();
    if (!PHOTO_TYPES.includes(type)) throw new Error('The preview is not an image.');
    return `data:${type};base64,${bytesToBase64(new Uint8Array(response.data))}`;
  },
};

export { STATUS };
export default service;
