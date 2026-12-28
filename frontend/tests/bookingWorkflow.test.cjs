const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./support/ui.cjs');

const load = loader({
  'services/api': {}, 'services/BarberService': {}, 'services/bookingService': {},
  'store/useAuthStore': {}, 'utils/noticeRoute': {},
});
const { bookingCard } = load('utils/bookingCard');
const id = 'a'.repeat(24);

test('a confirmed visit keeps the populated salon and barber and only offers actions on Upcoming', () => {
  const row = { _id: id, branchId: { name: 'A' }, salon: { name: 'B' },
    barberId: { userId: { name: 'Hassan' } }, statusId: { name: 'CONFIRMED' } };
  const current = bookingCard(row, 'upcoming');
  assert.equal(current.salon.name, 'A');
  assert.equal(current.barberName, 'Hassan');
  assert.equal(current.canMessage, true);
  assert.equal(current.canCancel, true);
  assert.equal(current.canPay, false);
  const past = bookingCard(row, 'past');
  assert.equal(past.canMessage, false);
  assert.equal(past.canCancel, false);
});

test('a reschedule asks for an answer first', () => {
  const card = bookingCard({ status: 'PENDING_CUSTOMER_RESCHEDULE' }, 'upcoming');
  assert.equal(card.awaitingReschedule, true);
  assert.equal(card.canRefreshStatus, true);
  assert.equal(card.canCancel, false);
  assert.equal(card.canPay, false);
});

test('deposit action follows the hold, payment and off-peak rules', () => {
  const row = { status: 'PENDING_CUSTOMER', depositAmount: 250, holdExpiresAt: '2099-12-31T12:00:00Z' };
  assert.equal(bookingCard(row, 'upcoming').canPay, true);
  assert.equal(bookingCard(row, 'past').canPay, false);
  for (const patch of [{ depositPaid: true }, { isOffPeakBooking: true }, { holdExpiresAt: '2000-01-01' }]) {
    assert.equal(bookingCard({ ...row, ...patch }, 'upcoming').canPay, false);
  }
});

test('an unverified review request cannot reveal a rating or open the editor', () => {
  const row = { bookingId: id, status: 'COMPLETED', review: null, canReview: true };
  assert.equal(bookingCard(row, 'past', 'create').action, 'create');
  assert.equal(bookingCard(row, 'past', 'unverified').action, null);
  row.review = { bookingId: id, rating: 5 };
  assert.equal(bookingCard(row, 'past', 'unverified').saved, null);
  assert.equal(bookingCard(row, 'past', 'locked').saved.rating, 5);
  row.review.bookingId = 'b'.repeat(24);
  assert.equal(bookingCard(row, 'past', 'locked').saved, null);
});

test('recovery requires complete consistent pages before allowing a new submission', async () => {
  let pages = [];
  const { findExisting } = loader({ 'services/bookingService': {
    getMyQueue: async () => ({ success: true, data: null }),
    getAllBookings: async () => pages.shift(),
  } })('services/bookingRecovery');
  const page = { total: 1, page: 1, totalPages: 1, bookings: [{ _id: id, status: 'COMPLETED' }] };
  pages = [page, { ...page, bookings: [] }, { ...page, bookings: [{ _id: id, status: 'PENDING' }] }];
  assert.equal(await findExisting('session'), false);
  await assert.rejects(findExisting('session'), /Unable to check/);
  assert.equal(await findExisting('session'), true);
  await assert.rejects(findExisting('session', () => false), /Unable to check/);
});
