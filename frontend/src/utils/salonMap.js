// Positions, distances, public photos and marker grouping for the discovery map.
// Everything here is plain data in, plain data out.

const number = value => (typeof value === 'number' ? value
  : typeof value === 'string' && value.trim() ? Number(value) : NaN);

function position(longitude, latitude) {
  const lng = number(longitude);
  const lat = number(latitude);
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) return null;
  // 0, 0 is an unset position, not a salon in the Atlantic.
  return lng === 0 && lat === 0 ? null : [lng, lat];
}

// [longitude, latitude] or null. GeoJSON first, then the older flat shapes.
export function salonCoordinates(salon) {
  const place = salon?.location || salon?.geoLocation;
  const pair = place?.coordinates || salon?.coordinates;
  if (Array.isArray(pair) && pair.length === 2) {
    const found = position(pair[0], pair[1]);
    if (found) return found;
  }
  return position(
    place?.longitude ?? place?.lng ?? salon?.longitude ?? salon?.lng,
    place?.latitude ?? place?.lat ?? salon?.latitude ?? salon?.lat
  );
}

const rad = degrees => (degrees * Math.PI) / 180;

// Straight-line kilometres between two positions.
export function distanceKm(from, to) {
  if (!from || !to) return null;
  const dLat = rad(to[1] - from[1]);
  const dLng = rad(to[0] - from[0]);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(from[1])) * Math.cos(rad(to[1])) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Empty unless the customer's real position and the salon's position are both known.
export function distanceLabel(from, salon) {
  const km = distanceKm(from, salonCoordinates(salon));
  if (km === null) return '';
  if (km < 0.1) return 'Less than 100 m away';
  if (km < 0.95) return `${Math.round(km * 10) * 100} m away`;
  return km < 10 ? `${km.toFixed(1)} km away` : `${Math.round(km)} km away`;
}

export const salonPlace = salon =>
  [salon?.area, salon?.city].filter(part => typeof part === 'string' && part.trim()).join(', ') ||
  salon?.address || 'Address not added yet';

// The address with its area and city, without saying either twice.
export function salonAddress(salon) {
  const address = typeof salon?.address === 'string' ? salon.address.trim() : '';
  if (!address) return salonPlace(salon);
  const rest = [salon.area, salon.city].filter(part => typeof part === 'string' && part.trim() &&
    !address.toLowerCase().includes(part.trim().toLowerCase()));
  return [address, ...rest].join(', ');
}

export const initialsOf = name => String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2)
  .map(word => Array.from(word)[0].toUpperCase()).join('');

// ---------- photos ----------
// Only what the salon published: the cover, then the gallery. Verification photos use other
// fields and Cloudinary's "authenticated" delivery type, and are refused here as well.
const isPublicPhoto = url => typeof url === 'string' && /^https:\/\/\S+$/i.test(url) &&
  !/\/(authenticated|private)\//i.test(url);

export const publicPhotos = salon => [...new Set(
  [salon?.coverPhoto, ...(Array.isArray(salon?.gallery) ? salon.gallery : [])].filter(isPublicPhoto)
)];

// The same photo cut to the size it is shown at. Signed or already changed addresses are left alone.
export function sizedPhoto(url, width, height = width) {
  const match = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(v\d+\/.+)$/i.exec(url || '');
  return match ? `${match[1]}c_fill,w_${Math.round(width)},h_${Math.round(height)},q_auto,f_auto/${match[2]}` : url;
}

// What to try for a thumbnail, in order, before falling back to initials.
export const thumbSources = (photos, size) =>
  [...new Set((photos || []).slice(0, 3).flatMap(url => [sizedPhoto(url, size), url]))];

// ---------- marker grouping ----------
// Web Mercator on MapLibre's 512 px tiles, in screen points.
export function toPixels([lng, lat], zoom) {
  const world = 512 * 2 ** zoom;
  const sin = Math.min(0.9999, Math.max(-0.9999, Math.sin(rad(lat))));
  return [((lng + 180) / 360) * world, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world];
}

// From this zoom a marker has room for its name.
export const NAME_ZOOM = 12.5;
export const MAX_MARKERS = 40;
const NAMED = [168, 60];
const COMPACT = [56, 58];

const inside = ([lng, lat], bounds) => {
  if (!Array.isArray(bounds) || bounds.length !== 4) return true;
  const [west, south, east, north] = bounds;
  const x = (east - west) * 0.15;
  const y = (north - south) * 0.15;
  return lng >= west - x && lng <= east + x && lat >= south - y && lat <= north + y;
};

/**
 * Salons whose markers would overlap share one marker, so every salon stays reachable.
 * The selected salon always keeps a marker of its own. No salon is dropped to stay within
 * the limit: groups get larger instead.
 */
export function groupSalons(salons, { zoom, bounds, selectedId, max = MAX_MARKERS }) {
  const named = zoom >= NAME_ZOOM;
  const points = [];
  let selected = null;
  for (const salon of salons || []) {
    const at = salonCoordinates(salon);
    if (!at || !salon._id) continue;
    if (selectedId && String(salon._id) === String(selectedId)) selected = { key: String(salon._id), at, salons: [salon] };
    else points.push({ salon, at, pixel: toPixels(at, zoom) });
  }
  if (Array.isArray(bounds) && bounds.length === 4) {
    const [west, south, east, north] = bounds;
    const priority = ({ at: [lng, lat] }) =>
      lng >= west && lng <= east && lat >= south && lat <= north ? 0 : 1;
    points.sort((a, b) => priority(a) - priority(b));
  }
  let [width, height] = named ? NAMED : COMPACT;
  let visible;
  for (let attempt = 0; attempt < 12; attempt++) {
    const groups = [];
    for (const point of points) {
      const home = groups.find(group => Math.abs(group.pixel[0] - point.pixel[0]) < width &&
        Math.abs(group.pixel[1] - point.pixel[1]) < height);
      if (home) home.salons.push(point.salon);
      else groups.push({ key: String(point.salon._id), at: point.at, pixel: point.pixel, salons: [point.salon] });
    }
    visible = groups.filter(group => inside(group.at, bounds));
    if (visible.length <= max) break;
    width *= 1.5;
    height *= 1.5;
  }
  return { named, groups: visible.map(({ key, at, salons: rows }) => ({ key, at, salons: rows })), selected };
}

// [west, south, east, north] around the positions, or null.
export function boundsOf(positions) {
  if (!positions?.length) return null;
  const lngs = positions.map(p => p[0]);
  const lats = positions.map(p => p[1]);
  return [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
}

// Nearly one point: centre it rather than zooming to street furniture.
export const isOnePlace = bounds => !!bounds && bounds[2] - bounds[0] < 0.002 && bounds[3] - bounds[1] < 0.002;

export const clampZoom = zoom => Math.max(3, Math.min(19, zoom));
