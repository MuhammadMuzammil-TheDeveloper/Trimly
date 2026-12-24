import api from './api';
import barberService from './BarberService';
import bookingService from './bookingService';
import useAuthStore from '../store/useAuthStore';
import { accountId, validId } from '../utils/noticeRoute';

const day = value => String(value || '').slice(0, 10);
const clock = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const cash = value => Number.isFinite(value) && value >= 0;
const status = row => row?.statusId?.name || row?.status?.name || row?.status;
const pending = new Set();

const pkt = ms => new Date(ms).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' }) + ' PKT';

export function atSalon(date, time) {
  if (!clock(time) || !/^\d{4}-\d\d-\d\d$/.test(date)) return NaN;
  const stamp = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(stamp) || day(new Date(stamp).toISOString()) !== date) return NaN;
  return Date.parse(date + 'T' + time + ':00+05:00');
}

// Rescheduling rules (backend barberRescheduleService). The original appointment must still be at
// least 60 minutes away; an off-peak booking needs 65 because the customer needs time to answer.
// The new time is always checked against 60. Exactly on the limit is allowed.
export const RESCHEDULE_MINUTES = 60;
export const OFF_PEAK_RESCHEDULE_MINUTES = 65;
export const rescheduleCutoffMinutes = row =>
  row?.isOffPeakBooking === true ? OFF_PEAK_RESCHEDULE_MINUTES : RESCHEDULE_MINUTES;

// Can this appointment still be moved? An unreadable date or time is never treated as far enough away.
export function canReschedule(row, now = Date.now()) {
  const starts = atSalon(row?.date, row?.startTime);
  return Number.isFinite(starts) && starts - now >= rescheduleCutoffMinutes(row) * 60000;
}

// Is the proposed new time far enough away?
export function newTimeAllowed(date, time, now = Date.now()) {
  const starts = atSalon(date, time);
  return Number.isFinite(starts) && starts - now >= RESCHEDULE_MINUTES * 60000;
}

export function requestDeadline(row) {
  return status(row) === 'PENDING_BARBER_APPROVAL'
    ? atSalon(row.date, row.startTime) - 3600000
    : Date.parse(row?.holdExpiresAt);
}

export function paymentOpen(row, now = Date.now()) {
  return status(row) === 'PENDING_CUSTOMER' && Date.parse(row.holdExpiresAt) > now &&
    cash(row.depositAmount) && !row.isOffPeakBooking && !row.depositPaid && !row.paidAt;
}

export function proposalOf(row, now = Date.now()) {
  if (status(row) !== 'PENDING_CUSTOMER_RESCHEDULE') return null;
  const date = day(row.rescheduleProposedDate);
  const start = row.proposal?.newStartTime ?? row.rescheduleProposedStartTime;
  const end = row.proposal?.newEndTime ?? row.rescheduleProposedEndTime;
  const expires = Date.parse(row.proposal?.expiresAt ?? row.holdExpiresAt);
  const reason = row.rescheduleReason;
  if (!(expires > now) || !(atSalon(date, start) > now) || !clock(end) ||
      typeof reason !== 'string' || !reason.trim()) return null;
  return { date, start, end, expires, reason };
}

export function proposalBody(date, start, reason) {
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (!Number.isFinite(atSalon(date, start)) || text.length < 3 || text.length > 500) return null;
  return { newDate: date, newStartTime: start, reason: text };
}

function auth(owner, role) {
  const state = useAuthStore.getState();
  if (!owner || !state.isAuthenticated || !state.token || accountId(state.user) !== owner ||
      !state.user?.roles?.includes(role)) throw new Error('Session changed. Reopen the appointment.');
  return state.token;
}

function check(value) {
  if (!value) throw new Error('Appointment changed or could not be confirmed. Refresh your bookings before continuing.');
}

function verified(reply, id, expected) {
  const row = reply?.data;
  check(reply?.success === true && row?.bookingId === id && status(row) === expected);
  return row;
}

async function patch(id, path, body, token) {
  const reply = await api.patch('/api/bookings/' + id + '/' + path, body,
    { headers: { Authorization: 'Bearer ' + token } });
  return reply.data;
}

export async function barberDetail(id, owner) {
  check(validId(id));
  const reply = await barberService.getBookingRequestDetails(id, auth(owner, 'BARBER'));
  auth(owner, 'BARBER');
  const row = reply?.data;
  check(reply?.success === true && row?.bookingId === id && row.barberId === owner);
  return row;
}

// Serialize across the inbox and booking screens. An uncertain write is never replayed here.
async function once(id, owner, run) {
  check(validId(id) && !!owner);
  const key = owner + '/' + id;
  if (pending.has(key)) throw new Error('A request is already in progress.');
  pending.add(key);
  try { return await run(); } finally { pending.delete(key); }
}

export function barberAction(id, owner, action, input, current) {
  return once(id, owner, async () => {
    const row = await barberDetail(id, owner);
    check(current());
    const token = auth(owner, 'BARBER');
    const starts = atSalon(row.date, row.startTime);
    const state = status(row);
    let result;
    if (action === 'ACCEPT' || action === 'REJECT') {
      const offPeak = state === 'PENDING_BARBER_APPROVAL';
      check((offPeak || state === 'PENDING_BARBER') && requestDeadline(row) > Date.now());
      check(state === input?.status);
      const reason = input?.reason?.trim();
      const reject = action === 'REJECT';
      if (reject) check(reason && reason.length >= 3 && reason.length <= 500);
      if (offPeak) {
        // This endpoint returns a message only. Verify the saved booking separately.
        const reply = await patch(id, 'off-peak-respond', reject ? { action, reason } : { action }, token);
        check(reply?.success === true && current());
        result = await barberDetail(id, owner);
        check(status(result) === (reject ? 'REJECTED' : 'CONFIRMED'));
      } else {
        const reply = reject ? await barberService.rejectBooking(id, reason, token)
          : await barberService.acceptBooking(id, token);
        result = verified(reply, id, reject ? 'REJECTED' : 'PENDING_CUSTOMER');
      }
    } else if (action === 'START') {
      // An unreadable date or time is never treated as a time that has passed.
      check(input === true && state === 'CONFIRMED' && Number.isFinite(starts));
      if (starts > Date.now()) throw new Error('You can start this service from ' + pkt(starts) + '.');
      result = verified(await barberService.startBooking(id, token), id, 'IN_PROGRESS');
    } else if (action === 'COMPLETE') {
      check(state === 'IN_PROGRESS' && typeof input?.paid === 'boolean' &&
        cash(row.remainingAmount) && row.remainingAmount === input.amount);
      result = verified(await barberService.completeBooking(id, token, input.paid), id, 'COMPLETED');
      check(result.remainingPaid === input.paid && result.remainingAmount === input.amount);
    } else if (action === 'NO_SHOW') {
      check(state === 'CONFIRMED' && Number.isFinite(starts));
      if (starts + 600000 > Date.now()) throw new Error('You can mark a no-show from ' + pkt(starts + 600000) + '.');
      result = verified(await patch(id, 'no-show', {}, token), id, 'NO_SHOW');
      check(result.depositForfeited === true);
    } else {
      check(state === 'CONFIRMED' && action === 'PROPOSE');
      const body = proposalBody(input?.newDate, input?.newStartTime, input?.reason);
      check(body && canReschedule(row) && newTimeAllowed(body.newDate, body.newStartTime) &&
        (body.newDate !== row.date || body.newStartTime !== row.startTime));
      result = verified(await patch(id, 'barber-reschedule', body, token), id, 'PENDING_CUSTOMER_RESCHEDULE');
      check(result.reason === body.reason && day(result.proposed?.date) === body.newDate &&
        result.proposed?.startTime === body.newStartTime && clock(result.proposed?.endTime));
    }
    auth(owner, 'BARBER');
    return result;
  });
}

export function customerAction(snapshot, owner, action, current) {
  const id = snapshot?._id || snapshot?.bookingId;
  return once(id, owner, async () => {
    const reply = await api.get('/api/bookings/' + id,
      { headers: { Authorization: 'Bearer ' + auth(owner, 'CUSTOMER') } });
    const row = reply.data?.data;
    check(current() && reply.data?.success === true && (row?._id || row?.bookingId) === id);
    const token = auth(owner, 'CUSTOMER');
    let result;
    if (action === 'PAY') {
      check(paymentOpen(snapshot) && paymentOpen(row) && row.depositAmount === snapshot.depositAmount &&
        Date.parse(row.holdExpiresAt) === Date.parse(snapshot.holdExpiresAt));
      result = verified(await bookingService.payForBooking(id, token), id, 'CONFIRMED');
      check(result.amountPaid === row.depositAmount && !!result.paymentId);
    } else {
      check(action === 'ACCEPT' || action === 'REJECT');
      const proposal = proposalOf(row);
      check(proposal && JSON.stringify(proposal) === JSON.stringify(proposalOf(snapshot)));
      result = verified(await patch(id, 'respond-reschedule', { action }, token), id,
        action === 'ACCEPT' ? 'CONFIRMED' : 'CANCELLED');
      if (action === 'ACCEPT') check(day(result.date) === proposal.date &&
        result.startTime === proposal.start && result.endTime === proposal.end);
    }
    auth(owner, 'CUSTOMER');
    return result;
  });
}

export function actionError(error) {
  const body = error?.response?.data;
  const info = body?.error?.details;
  const when = info?.startsAt || info?.allowedAt;
  const suffix = Number.isFinite(Date.parse(when))
    ? ' ' + new Date(when).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' }) + ' PKT' : '';
  // The server names the cutoff it used, so the message is right for off-peak bookings too.
  if (body?.error?.code === 'TOO_LATE_TO_RESCHEDULE') {
    const minutes = Number.isInteger(info?.cutoffMinutes) ? info.cutoffMinutes : RESCHEDULE_MINUTES;
    return 'This appointment can no longer be rescheduled. Changes need at least ' + minutes +
      ' minutes before it starts. The appointment has been refreshed.';
  }
  if (error?.response?.status >= 500 || (!body && error?.isAxiosError)) {
    return 'Result uncertain. Check your bookings before trying again.';
  }
  return (body?.error?.message || body?.message || error.message || 'Check your bookings.') + suffix;
}
