// Trimly M7 shared fixtures. TEST DATA ONLY.
// Statistics (P4-45), loyalty notices (P4-44), review requests with their bookings (P4-43) and owner feedback
// alerts (P4-42) follow the rc3 contract.
// This is the one canonical copy. The folder is outside src/, so Metro never bundles it,
// and `node --test` only picks up *.test.cjs, so this file is not run as a test by itself.
// Self-check from the repo root:  node frontend/tests/support/m7Fixtures.cjs
// No installation needed (Node 18+). Synthetic IDs, no personal data, no real secrets.
'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

// ---------------------------------------------------------------- ids and clock
const id = n => n.toString(16).padStart(24, '0');
const ids = {
  owner: id(1), customer: id(2), branch: id(3), otherBranch: id(4), booking: id(5),
  review: id(6), otherAccount: id(7), barber: id(8), otherBooking: id(9), service: id(0xa0),
};
// Fixed test clock: Tuesday 22 Dec 2026, 15:30 Asia/Karachi.
const NOW = '2026-12-22T10:30:00.000Z';
// One visit: completed at 15:00 PKT, so its review request is due 120 minutes later, after NOW.
const COMPLETED_AT = '2026-12-22T10:00:00.000Z';
const REQUESTED_AT = '2026-12-22T12:00:00.000Z';

// ---------------------------------------------------------------- envelopes
const ok = (data, message) => (message ? { success: true, message, data } : { success: true, data });
// What an Axios rejection looks like. `legacy` adds the top-level message some controllers still send.
const axiosError = (status, body, headers = {}) => ({ isAxiosError: true, response: { status, headers, data: body } });
const fail = (status, code, message, { legacy = false } = {}) =>
  axiosError(status, { success: false, ...(legacy && { message }), error: { code, message } });

// Each entry mirrors what the current controller really sends (main @ c882199).
const errors = {
  // backend/controller/ownerController.js sendStatisticsError
  statsForbidden: fail(403, 'FORBIDDEN', 'You do not have access to this salon or barber'),
  statsNotApproved: fail(403, 'BRANCH_NOT_APPROVED', 'This salon is not approved yet'),
  statsBranchNotFound: fail(404, 'BRANCH_NOT_FOUND', 'No salon found for this branch'),
  // backend/middleware/requireOperatingBranch.js (runs before the controller on owner routes)
  middlewareNotApproved: axiosError(403, { success: false, error: { code: 'BRANCH_NOT_APPROVED',
    message: 'This salon is not approved yet. It can be used after admin approval.', approvalStatus: 'PENDING' } }),
  // backend/controller/reviewController.js sendReviewError: code UNAUTHORIZED with status 403, plus legacy message
  reviewsForbidden: fail(403, 'UNAUTHORIZED', 'This salon is not yours', { legacy: true }),
  reviewsBranchNotFound: fail(404, 'BRANCH_NOT_FOUND', 'Salon not found', { legacy: true }),
  alreadyReviewed: fail(409, 'ALREADY_REVIEWED', 'You have already reviewed this booking', { legacy: true }),
  reviewWindowClosed: fail(422, 'REVIEW_WINDOW_CLOSED', 'Reviews can be written within 14 days of the visit', { legacy: true }),
  editWindowClosed: fail(422, 'EDIT_WINDOW_CLOSED', 'Reviews can be edited within 24 hours of submitting', { legacy: true }),
  invalidBooking: fail(400, 'INVALID_BOOKING', "Booking not found, not completed, or doesn't belong to you", { legacy: true }),
  // backend/controller/bookingController.js handleError: message only, no code
  bookingNotFound: axiosError(404, { success: false, message: 'Booking not found' }),
  unauthenticated: axiosError(401, { success: false, message: 'Authentication required' }),
  // Only auth routes are rate limited today; the app must still honour Retry-After if one appears.
  rateLimited: axiosError(429, { success: false, error: { code: 'TOO_MANY_REQUESTS',
    message: 'Too many requests. Try again in 30 seconds.' } }, { 'retry-after': '30' }),
  server: fail(500, 'SERVER_ERROR', 'Internal server error'),
  network: { isAxiosError: true, message: 'Network Error', code: 'ERR_NETWORK' }, // no response at all
};

// ---------------------------------------------------------------- P4-45 statistics
// Shape of GET /api/owner/statistics (rc3), with the additive data.branchId echo.
// Scenario: completed visits worth 900, 1500 (1600 list price minus a PKR 100 loyalty discount) and 800,
// plus one cancellation. Expect PKR 3200, 3 completed, 4 total.
const RANGES = {
  // from = start of the first bucket (PKT midnight). `to` = end of TOMORROW (PKT), as the current code
  // returns; counts include tomorrow, chart buckets and revenue never do. Do not build buckets from from/to.
  week: { from: '2026-12-15T19:00:00.000Z', labels: ['Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue'] },
  month: { from: '2026-11-24T19:00:00.000Z', labels: ['Week 1', 'Week 2', 'Week 3', 'Week 4'] },
  // rc3: year starts on the 1st of the month 11 months back, matching the 12 month buckets.
  year: { from: '2025-12-31T19:00:00.000Z',
    labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] },
};
const TO = '2026-12-23T18:59:59.999Z';

function stats({ period = 'week', empty = false, branchId = ids.branch, legacy = false,
  tomorrowPending = false, yearGap = false } = {}) {
  const range = RANGES[period];
  if (!range) throw new Error(`Unknown period ${period}`);
  const revenueTrend = range.labels.map(label => ({ label, revenue: 0, appointments: 0 }));
  if (!empty) {
    if (period === 'week') {
      Object.assign(revenueTrend.at(-1), { appointments: 2, revenue: 2300 }); // 1500 + 800 today
      Object.assign(revenueTrend.at(-2), { appointments: 1, revenue: 900 }); // yesterday
    } else {
      Object.assign(revenueTrend.at(-1), { appointments: 3, revenue: 3200 });
    }
  }
  // yearGap reproduces a known server fault: the totals cover 365 days while the bars cover 12 calendar months,
  // so a visit worth 1200 on 27 Dec 2025 is in the summary and in no bar.
  const completed = (empty ? 0 : 3) + (yearGap ? 1 : 0);
  const cancelled = empty ? 0 : 1;
  const pending = tomorrowPending ? 1 : 0; // a request for tomorrow: counted, never charted
  const total = completed + cancelled + pending;
  const revenue = (empty ? 0 : 3200) + (yearGap ? 1200 : 0);
  const data = {
    period,
    from: yearGap ? '2025-12-22T19:00:00.000Z' : range.from,
    to: TO,
    summary: {
      totalAppointments: total,
      completedAppointments: completed,
      cancelledAppointments: cancelled,
      rejectedAppointments: 0,
      noShowAppointments: 0,
      expiredAppointments: 0,
      pendingRequests: pending,
      upcomingAppointments: 0,
      totalRevenue: revenue,
      averageBookingValue: completed ? Math.round(revenue / completed) : 0,
      uniqueCustomers: empty ? 0 : 2,
      completionRate: completed + cancelled ? Math.round((completed / (completed + cancelled)) * 100) : 0,
    },
    revenueTrend,
    peakHours: empty ? [] : [{ label: '4 PM', appointments: 2 }, { label: '1 PM', appointments: 1 }],
    // services.price is the price after a service discount but BEFORE a loyalty discount, so this
    // list does not have to add up to summary.totalRevenue (3300 here vs 3200).
    topServices: empty ? [] : [
      { name: 'Haircut', appointments: 2, revenue: 1700 },
      { name: 'Beard trim', appointments: 1, revenue: 1600 },
    ],
    topBarbers: empty ? [] : [{ id: ids.barber, name: 'Test Barber', appointments: 3, revenue: 3200 }],
    rating: empty ? { average: 0, count: 0 } : { average: 2, count: 1 },
  };
  if (!legacy) data.branchId = branchId; // proposed echo; old servers omit it
  return ok(data, 'Salon statistics fetched successfully');
}

// ---------------------------------------------------------------- notifications
// Inbox row = the stored Notification document (backend/model/notificationModel.js). There is NO top-level
// recipientRole field in the schema: it travels in row.data (and flat in push data).
// `bookingId: null` is an aggregate-only event: the field is left out everywhere, as rc3 section 7 allows.
function notice({ n, type, account, role, title, message, data, bookingId = ids.booking, sentAt = NOW }) {
  const row = {
    _id: id(n), userId: account, ...(bookingId && { bookingId }), type, title, message,
    data: { ...(bookingId && { bookingId }), ...data, recipientRole: role },
    scheduledAt: null, status: 'SENT', isRead: false, readAt: null,
    sentAt, createdAt: sentAt, updatedAt: sentAt,
  };
  // Flat Expo content.data, as expoPushService.pushData builds it, extended per type (rc3 section 7).
  const push = { type, recipientId: account, notificationId: row._id, sentAt,
    ...(bookingId && { bookingId }), recipientRole: role };
  for (const key of ['branchId', 'alertId', 'reviewId']) if (data[key]) push[key] = data[key];
  return { row, push, socket: ok(row) }; // new_notification payload is { success: true, data: <row> }
}

// REVIEW_NEGATIVE is a trend for one salon, never one review. branchId and alertId are always there; a review and a
// booking anchor are optional. rc3 gives alertId no format, so these are deliberately not ObjectIds.
const alert = ({ n, alertId, branchId = ids.branch, reviewId, bookingId = null, sentAt }) => notice({ n, type: 'REVIEW_NEGATIVE',
  account: ids.owner, role: 'SALON_OWNER', title: 'Recent feedback needs attention',
  message: 'Your salon\u2019s review trend needs attention.', bookingId, sentAt,
  data: { branchId, alertId, ...(reviewId && { reviewId }) } });
const alerts = {
  aggregate: alert({ n: 0x40, alertId: 'trend-a1' }),
  anchored: alert({ n: 0x41, alertId: 'trend-a2', bookingId: ids.booking }),
  withReview: alert({ n: 0x42, alertId: 'trend-a3', reviewId: ids.review, bookingId: ids.booking }),
  aggregateWithReview: alert({ n: 0x43, alertId: 'trend-a4', reviewId: ids.review }),
  // The review has since gone from the owner's list.
  missingReview: alert({ n: 0x44, alertId: 'trend-a5', reviewId: id(0x4f) }),
  // A later alert for the same salon and booking as `anchored`, and one for the owner's second salon.
  later: alert({ n: 0x45, alertId: 'trend-a6', bookingId: ids.booking, sentAt: '2026-12-22T11:30:00.000Z' }),
  otherSalon: alert({ n: 0x46, alertId: 'trend-b1', branchId: ids.otherBranch }),
  // A salon that is not in the owner's list.
  foreignSalon: alert({ n: 0x47, alertId: 'trend-c1', branchId: id(0x48) }),
};
const negative = alerts.withReview;
const without = (event, key) => { // as if the sender had left the field out of both envelopes
  const copy = structuredClone({ row: event.row, push: event.push });
  delete copy.row.data[key];
  delete copy.push[key];
  return copy;
};
const badAlerts = {
  missingBranch: without(alerts.withReview, 'branchId'), missingAlertId: without(alerts.withReview, 'alertId'),
  wrongRole: { row: { ...negative.row, data: { ...negative.row.data, recipientRole: 'CUSTOMER' } },
    push: { ...negative.push, recipientRole: 'CUSTOMER' } },
  conflictingAlert: { row: { ...negative.row, alertId: 'trend-zz' }, push: { ...negative.push, data: { alertId: 'trend-zz' } } },
  conflictingReview: { row: { ...negative.row, reviewId: id(0x4e) }, push: { ...negative.push, data: { reviewId: id(0x4e) } } },
  conflictingBooking: { row: { ...negative.row, data: { ...negative.row.data, bookingId: ids.otherBooking } },
    push: { ...negative.push, data: { bookingId: ids.otherBooking } } },
};
const request = notice({ n: 0x11, type: 'REVIEW_REQUESTED', account: ids.customer, role: 'CUSTOMER',
  title: 'How was your visit?', message: 'Tap to rate your recent visit.', data: { branchId: ids.branch }, sentAt: REQUESTED_AT });
// A second visit at another salon of the same customer.
const otherRequest = notice({ n: 0x18, type: 'REVIEW_REQUESTED', account: ids.customer, role: 'CUSTOMER',
  title: 'How was your visit?', message: 'Tap to rate your recent visit.', data: { branchId: ids.otherBranch },
  bookingId: ids.otherBooking, sentAt: '2026-12-22T12:01:00.000Z' });
const points = notice({ n: 0x12, type: 'LOYALTY_EARNED', account: ids.customer, role: 'CUSTOMER',
  title: 'Points added', message: 'You earned 15 loyalty points for your visit.', data: { pointsAwarded: 15 } });
const bonusPoints = notice({ n: 0x13, type: 'LOYALTY_EARNED', account: ids.customer, role: 'CUSTOMER',
  title: 'Points added', message: 'You earned 35 loyalty points for your visit, including a 20 point bonus.',
  data: { pointsAwarded: 35 }, bookingId: ids.otherBooking });
// BOOKING_COMPLETED stays. Legacy copy names the points; with M7_LOYALTY_CONFIRMATION on it becomes generic.
const completedLegacy = notice({ n: 0x14, type: 'BOOKING_COMPLETED', account: ids.customer, role: 'CUSTOMER',
  title: 'Visit completed', message: 'Thank you for visiting. You earned 15 loyalty points.',
  data: { startTime: '15:00', pointsAwarded: 15, remainingPaid: true, remainingAmount: 1050 } });
const completedGeneric = notice({ n: 0x15, type: 'BOOKING_COMPLETED', account: ids.customer, role: 'CUSTOMER',
  title: 'Visit completed', message: 'Thank you for visiting.',
  data: { startTime: '15:00', remainingPaid: true, remainingAmount: 1050 } });
// Balance not collected: no award, so no LOYALTY_EARNED exists for this visit in either mode.
const completedUnpaid = notice({ n: 0x17, type: 'BOOKING_COMPLETED', account: ids.customer, role: 'CUSTOMER',
  title: 'Visit completed', message: 'Your visit is completed. PKR 1050 is still unpaid, so no loyalty points were added.',
  data: { startTime: '15:00', pointsAwarded: 0, remainingPaid: false, remainingAmount: 1050 } });
// What one visit delivers. One award is described once: by the legacy completion, or by LOYALTY_EARNED.
const visit = { legacy: [completedLegacy], confirmed: [completedGeneric, points], unpaid: [completedUnpaid] };
// Negative cases.
const wrongRecipient = { ...negative.push, recipientId: ids.otherAccount };
const conflictingBranch = { row: { ...negative.row, data: { ...negative.row.data, branchId: ids.otherBranch } },
  push: negative.push };
const unknownType = notice({ n: 0x16, type: 'SOMETHING_NEW', account: ids.customer, role: 'CUSTOMER',
  title: 'Trimly', message: 'Open Trimly to view this update.', data: {} });

const inbox = (...events) => ok({ notifications: events.map(e => e.row),
  pagination: { total: events.length, page: 1, limit: 20, totalPages: events.length ? 1 : 0 } });
const unreadCount = n => ok({ unreadCount: n });
const markedRead = e => ok({ ...e.row, isRead: true, readAt: NOW }, 'Notification marked as read');

// ---------------------------------------------------------------- reviews (owner) and booking detail
const review = { _id: ids.review, branchId: ids.branch, barberId: ids.barber, rating: 2,
  comment: 'The wait was very long.', createdAt: NOW };
// GET /api/owner/salons lists approved salons only. One account can own both and also hold another role.
const ownerSalons = {
  one: ok({ total: 1, salons: [{ _id: ids.branch, name: 'Gulshan Cuts', address: 'Karachi', area: 'Gulshan', city: 'Karachi',
    approvalStatus: 'APPROVED', isOpen: true, createdAt: NOW }] }),
  none: ok({ total: 0, salons: [] }),
};
ownerSalons.two = ok({ total: 2, salons: [...ownerSalons.one.data.salons, { ...ownerSalons.one.data.salons[0],
  _id: ids.otherBranch, name: 'Clifton Grooming Lounge', area: 'Clifton' }] });
const multiRole = { ownerCustomer: ['SALON_OWNER', 'CUSTOMER'], ownerBarber: ['SALON_OWNER', 'BARBER'] };
// Ten unremarkable reviews for one page, newest page first.
const otherReviews = (page, branchId = ids.branch) => Array.from({ length: 10 }, (_, i) =>
  ({ ...review, _id: id(0x1000 * page + i), branchId, rating: 4, comment: `Visit ${page}-${i}` }));
const ownerReviews = (reviews = [review], { page = 1, total = reviews.length, limit = 10 } = {}) =>
  ok({ reviews, page, limit, total, totalPages: Math.ceil(total / limit),
    stats: { averageRating: reviews.length ? 2 : 0, totalRatings: total,
      fiveStar: 0, fourStar: 0, threeStar: 0, twoStar: total, oneStar: 0 } }, 'Reviews fetched successfully');

// GET /api/bookings/:bookingId. completedAt / review / canReview / canEditReview are the rc3 addition.
// `legacy: true` gives today's reply without them, where the app falls back to the past-bookings list.
// Salon and status arrive populated, as getBookingService sends them.
const REVIEW_TIMES = { // createdAt, editableUntil
  editable: [NOW, '2026-12-23T10:30:00.000Z'], locked: ['2026-12-20T11:00:00.000Z', '2026-12-21T11:00:00.000Z'],
};
function bookingDetail({ reviewed = false, editable = true, expired = false, legacy = false, status = 'COMPLETED',
  bookingId = ids.booking, branchId = ids.branch, customerId = ids.customer } = {}) {
  const completed = status === 'COMPLETED';
  const base = { _id: bookingId, customerId, branchId: { _id: branchId, name: 'Gulshan Cuts', address: 'Karachi' },
    barberId: { _id: ids.barber, name: 'Test Barber' }, statusId: { name: status },
    bookingDate: '2026-12-22T00:00:00.000Z', startTime: '14:15', endTime: '15:00', totalAmount: 1500,
    depositAmount: 450, services: [], canCancel: false, canReschedule: false, proposal: null, refund: null };
  if (legacy) return ok(base);
  const locked = reviewed && !editable;
  const completedAt = !completed ? null : expired ? '2026-12-01T10:00:00.000Z' : locked ? '2026-12-20T10:00:00.000Z' : COMPLETED_AT;
  const [createdAt, editableUntil] = REVIEW_TIMES[locked ? 'locked' : 'editable'];
  const saved = reviewed ? { _id: ids.review, bookingId, rating: 4, comment: 'Good cut',
    createdAt, updatedAt: createdAt, editableUntil, canEdit: editable } : null;
  return ok({ ...base, completedAt, review: saved, canReview: completed && !reviewed && !expired, canEditReview: reviewed && editable });
}
const reviewCases = {
  actionable: bookingDetail(), editable: bookingDetail({ reviewed: true }),
  locked: bookingDetail({ reviewed: true, editable: false }), expired: bookingDetail({ expired: true }),
  cancelled: bookingDetail({ status: 'CANCELLED' }), pending: bookingDetail({ status: 'PENDING_BARBER' }),
  legacy: bookingDetail({ legacy: true }), missing: errors.bookingNotFound,
  wrongBranch: bookingDetail({ branchId: ids.otherBranch }), wrongAccount: bookingDetail({ customerId: ids.otherAccount }),
};
// GET /api/bookings/past already sends the eligibility fields on every row.
const pastBookings = (rows, { page = 1, totalPages = 1 } = {}) =>
  ok({ bookings: rows.map(row => row.data), page, limit: 10, total: totalPages * 10, totalPages });
const olderVisits = page => Array.from({ length: 10 }, (_, i) => bookingDetail({ bookingId: id(0x100 * page + i), expired: true }));

// ---------------------------------------------------------------- loyalty
const rewards = ok({ balance: 115, completedCount: 3, visitsUntilBonus: 2, redeemablePoints: 100, nextExpiryAt: null });
const rewardsHistory = ok({ items: [
  { _id: id(0x20), bookingId: ids.booking, type: 'EARN', points: 15, balanceAfter: 115, reason: 'Visit completed', createdAt: NOW },
  { _id: id(0x21), bookingId: id(0x30), type: 'EARN', points: 100, balanceAfter: 100, reason: 'Visit completed', createdAt: '2026-12-10T09:00:00.000Z' },
], page: 1, limit: 10, total: 2, totalPages: 1 });

// ---------------------------------------------------------------- backend <-> n8n (server-side tests only)
const TEST_SECRET = 'test-only-secret-never-deploy';
const sign = (secret, timestamp, rawBody) =>
  'sha256=' + crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
function verify(secret, { timestamp, signature, rawBody, nowSeconds, toleranceSeconds = 300 }) {
  if (!/^\d+$/.test(String(timestamp)) || Math.abs(nowSeconds - Number(timestamp)) > toleranceSeconds) return false;
  const expected = Buffer.from(sign(secret, timestamp, rawBody));
  const received = Buffer.from(String(signature || ''));
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}
const nowSeconds = Math.floor(Date.parse(NOW) / 1000);
const outbound = {
  visitCompleted: { version: 1, eventId: `VISIT_COMPLETED:${ids.booking}`, type: 'VISIT_COMPLETED',
    bookingId: ids.booking, occurredAt: '2026-12-22T10:00:00.000Z', delayMinutes: 120 },
  loyaltyCredited: { version: 1, eventId: `LOYALTY_CREDITED:earn:${ids.booking}`, type: 'LOYALTY_CREDITED',
    bookingId: ids.booking, occurredAt: '2026-12-22T10:00:01.000Z', delayMinutes: 0 },
};
const dispatchRequest = e => ({ version: 1, eventId: e.eventId });
// Called one second early: the backend reschedules it, so no notice exists yet.
const earlyCallback = { at: '2026-12-22T11:59:59.000Z', body: dispatchRequest(outbound.visitCompleted), delivers: [] };
const dispatchReply = {
  sent: ok({ eventId: outbound.visitCompleted.eventId, outcome: 'SENT', notificationId: request.row._id }),
  duplicate: ok({ eventId: outbound.visitCompleted.eventId, outcome: 'DUPLICATE', notificationId: request.row._id }),
  skippedReviewed: ok({ eventId: outbound.visitCompleted.eventId, outcome: 'SKIPPED', reason: 'ALREADY_REVIEWED' }),
  skippedZero: ok({ eventId: outbound.loyaltyCredited.eventId, outcome: 'SKIPPED', reason: 'ZERO_POINTS' }),
  badSignature: { status: 401, body: { success: false, error: { code: 'INVALID_SIGNATURE', message: 'Invalid signature' } } },
  unknownEvent: { status: 404, body: { success: false, error: { code: 'EVENT_NOT_FOUND', message: 'Unknown event' } } },
};

module.exports = {
  ids, NOW, COMPLETED_AT, REQUESTED_AT, ok, fail, errors, stats, notice, alerts, badAlerts, negative, request, otherRequest, points, bonusPoints, completedLegacy,
  completedGeneric, completedUnpaid, visit, wrongRecipient, conflictingBranch, unknownType, inbox, unreadCount, markedRead, review,
  ownerSalons, multiRole, otherReviews, ownerReviews, bookingDetail, reviewCases, pastBookings, olderVisits, rewards, rewardsHistory, TEST_SECRET, sign, verify, nowSeconds, outbound,
  dispatchRequest, dispatchReply, earlyCallback,
};

// ---------------------------------------------------------------- self-check
if (require.main === module) {
  const sum = (rows, key) => rows.reduce((a, r) => a + r[key], 0);
  for (const period of ['week', 'month', 'year']) for (const empty of [true, false]) {
    for (const tomorrowPending of [false, true]) {
      const d = stats({ period, empty, tomorrowPending }).data;
      assert.equal(d.revenueTrend.length, { week: 7, month: 4, year: 12 }[period]);
      assert.equal(sum(d.revenueTrend, 'revenue'), d.summary.totalRevenue, `${period} revenue`);
      assert.equal(sum(d.revenueTrend, 'appointments'), d.summary.completedAppointments, `${period} completed`);
      assert.ok(d.revenueTrend.every(r => Number.isInteger(r.appointments) && r.appointments >= 0 && r.revenue >= 0));
      assert.equal(d.branchId, ids.branch);
    }
  }
  const s = stats().data.summary;
  assert.deepEqual([s.totalRevenue, s.completedAppointments, s.totalAppointments], [3200, 3, 4]);
  assert.equal(stats({ tomorrowPending: true }).data.summary.totalAppointments, 5); // counts move...
  assert.deepEqual(stats({ tomorrowPending: true }).data.revenueTrend, stats().data.revenueTrend); // ...chart does not
  assert.ok(!('branchId' in stats({ legacy: true }).data));
  const gap = stats({ period: 'year', yearGap: true }).data;
  assert.deepEqual([gap.summary.totalRevenue, sum(gap.revenueTrend, 'revenue')], [4400, 3200]); // on purpose
  assert.deepEqual([gap.summary.completedAppointments, sum(gap.revenueTrend, 'appointments')], [4, 3]);

  const pushKeys = new Set(['type', 'recipientId', 'notificationId', 'sentAt', 'bookingId', 'recipientRole', 'branchId', 'alertId', 'reviewId']);
  for (const e of [...Object.values(alerts), request, otherRequest, points, bonusPoints, completedLegacy, completedGeneric, completedUnpaid]) {
    assert.equal(e.row._id, e.push.notificationId);
    assert.equal(e.row.userId, e.push.recipientId);
    assert.equal(e.socket.data.userId, e.push.recipientId);
    assert.equal(e.row.sentAt, e.push.sentAt);
    assert.equal(e.row.type, e.push.type);
    assert.equal(e.row.bookingId, e.push.bookingId);
    assert.equal(e.row.data.recipientRole, e.push.recipientRole);
    assert.ok(!('recipientRole' in e.row), 'recipientRole is not a schema field');
    assert.ok(Object.keys(e.push).every(k => pushKeys.has(k)), `push allowlist ${e.row.type}`);
    assert.ok(Object.values(e.push).every(v => typeof v === 'string'), 'Expo data values are strings');
  }
  for (const [name, e] of Object.entries(alerts)) {
    assert.ok(e.push.branchId && e.push.alertId, `${name} names its salon and alert`);
    for (const key of ['branchId', 'alertId', 'reviewId', 'bookingId']) assert.equal(e.row.data[key], e.push[key], `${name} ${key}`);
    assert.equal('bookingId' in e.row, 'bookingId' in e.push, `${name} booking anchor`);
    assert.notEqual(e.push.alertId, e.push.notificationId, 'an alert ID is not a notice ID');
    assert.doesNotMatch(JSON.stringify(e.row), /customer|phone|sentiment|confidence|negative reviews|%/, `${name} says nothing private`);
  }
  assert.ok(!('bookingId' in alerts.aggregate.row) && !('reviewId' in alerts.aggregate.push));
  assert.equal(new Set(Object.values(alerts).map(e => e.push.alertId)).size, Object.keys(alerts).length);
  assert.equal(alerts.later.push.branchId + alerts.later.push.bookingId, alerts.anchored.push.branchId + alerts.anchored.push.bookingId);
  assert.ok(!('branchId' in badAlerts.missingBranch.push) && !('alertId' in badAlerts.missingAlertId.row.data));
  assert.ok(ownerSalons.two.data.salons.every(s => s.approvalStatus === 'APPROVED') &&
    !ownerSalons.two.data.salons.some(s => s._id === alerts.foreignSalon.push.branchId));
  assert.ok(Number.isInteger(points.row.data.pointsAwarded) && points.row.data.pointsAwarded > 0);
  assert.ok(!('pointsAwarded' in points.push) && !('balance' in points.push));
  assert.ok(!('pointsAwarded' in completedGeneric.row.data));
  for (const events of Object.values(visit)) {
    assert.equal(new Set(events.map(e => e.row.bookingId)).size, 1, 'one visit, one booking');
    assert.equal(new Set(events.map(e => e.row._id)).size, events.length, 'every notice has its own id');
    assert.ok(events.filter(e => e.row.data.pointsAwarded > 0).length <= 1, 'one award is described once');
  }
  assert.equal(inbox(request, points).data.pagination.total, 2);
  assert.equal(inbox().data.pagination.totalPages, 0);
  assert.equal(inbox(negative).data.notifications[0].userId, ids.owner);
  assert.notEqual(wrongRecipient.recipientId, negative.row.userId);

  assert.equal(bookingDetail().data.canReview, true);
  assert.equal(bookingDetail({ reviewed: true }).data.canReview, false);
  assert.equal(bookingDetail({ expired: true }).data.canReview, false);
  assert.ok(!('canReview' in bookingDetail({ legacy: true }).data));
  for (const [name, { data }] of Object.entries(reviewCases)) if (data && name !== 'legacy') {
    assert.ok(!(data.canReview && (data.review || data.canEditReview)), `${name} permissions agree`);
    if (data.review) assert.ok(data.completedAt < data.review.createdAt && data.review.createdAt < data.review.editableUntil, name);
    if (data.review) assert.equal(data.review.canEdit, REQUESTED_AT < data.review.editableUntil, name);
  }
  const { occurredAt, delayMinutes } = outbound.visitCompleted;
  const due = Date.parse(occurredAt) + delayMinutes * 60000;
  assert.equal(occurredAt, COMPLETED_AT);
  assert.ok(Date.parse(request.row.sentAt) >= due && Date.parse(earlyCallback.at) < due && !earlyCallback.delivers.length);

  const raw = JSON.stringify(outbound.visitCompleted);
  const sig = sign(TEST_SECRET, nowSeconds, raw);
  assert.ok(verify(TEST_SECRET, { timestamp: nowSeconds, signature: sig, rawBody: raw, nowSeconds }));
  assert.ok(!verify(TEST_SECRET, { timestamp: nowSeconds, signature: sig, rawBody: raw + ' ', nowSeconds }), 'tampered body');
  assert.ok(!verify('other-secret', { timestamp: nowSeconds, signature: sig, rawBody: raw, nowSeconds }), 'wrong secret');
  assert.ok(!verify(TEST_SECRET, { timestamp: nowSeconds, signature: sig, rawBody: raw, nowSeconds: nowSeconds + 301 }), 'stale');
  for (const e of Object.values(outbound)) {
    assert.ok(/^[A-Z_]+:/.test(e.eventId) && !/phone|email|token/i.test(JSON.stringify(e)));
  }
  console.log('M7 fixture consistency checks passed');
}
