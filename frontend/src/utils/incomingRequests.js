import { serverNow } from './serverClock';

export const requestId = request => request?.bookingId || request?._id;

const expiry = request => (request?.holdExpiresAt ? new Date(request.holdExpiresAt).getTime() : Infinity);

// One entry per booking, only those still running, the one ending soonest first.
export function requestQueue(rows) {
  const byId = new Map();
  rows.filter(Boolean).forEach(row => byId.set(requestId(row), row));
  return [...byId.values()].filter(row => expiry(row) > serverNow()).sort((a, b) => expiry(a) - expiry(b));
}
