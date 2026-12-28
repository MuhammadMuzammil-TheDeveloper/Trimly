import { reviewAction } from '../services/reviewService';
import { paymentOpen } from '../services/appointmentActions';
import { cancellableStatus } from './cancellation';

const active = new Set(['CONFIRMED', 'PENDING', 'PENDING_BARBER', 'PENDING_BARBER_APPROVAL',
  'PENDING_CUSTOMER', 'PENDING_CUSTOMER_RESCHEDULE', 'ACCEPTED', 'IN_PROGRESS']);

export function bookingBranch(row) {
  const id = row.branchId?._id || row.branchId || row.salonId?._id || row.salonId || row.salon?._id;
  return typeof id === 'string' && /^[a-f\d]{24}$/i.test(id) ? id : '';
}

const statusOf = row => String(row.status?.name || row.status || row.statusId?.name || '').toUpperCase();

// The server sorts upcoming visits by date and time, including cancelled visits.
export function featuredIndex(rows) {
  return rows.findIndex(row => active.has(statusOf(row)));
}

// Re-evaluate on render so server deadlines aren't cached in UI state.
// A notification's verification outcome can restrict the normal review action.
export function bookingCard(booking, activeTab, outcome) {
  const salon =
    booking.branchId && typeof booking.branchId === 'object'
      ? booking.branchId
      : booking.salonId && typeof booking.salonId === 'object'
        ? booking.salonId
        : booking.salon || {};

  const barber =
    booking.barberId && typeof booking.barberId === 'object'
      ? booking.barberId
      : booking.barber || {};

  const status = statusOf(booking) || 'PENDING';

  const isExpired = status === 'EXPIRED';

  const services = Array.isArray(booking.services)
    ? booking.services
    : [];

  const bookingDate = booking.bookingDate || booking.date;
  const bookingId = booking._id || booking.bookingId;

  // The requested visit offers a review only after its own check.
  const unchecked = !!outcome && !['create', 'edit'].includes(outcome);
  const action = unchecked ? null : reviewAction(booking);
  const saved = outcome !== 'unverified' && booking.review && booking.review.bookingId === bookingId && !booking.review.deletedAt &&
    Number.isInteger(booking.review.rating) && booking.review.rating >= 1 && booking.review.rating <= 5 &&
    (booking.review.comment == null || typeof booking.review.comment === 'string') ? booking.review : null;

  const barberName =
    barber.name ||
    barber.fullName ||
    barber.userId?.name ||
    booking.barberName ||
    'Barber';

  const canRefreshStatus =
    activeTab === 'upcoming' &&
    ['PENDING', 'PENDING_BARBER', 'PENDING_BARBER_APPROVAL', 'PENDING_CUSTOMER_RESCHEDULE', 'PENDING_CUSTOMER', 'ACCEPTED'].includes(status);

  const upcoming = activeTab === 'upcoming';
  return {
    salon, barberName, barberPhoto: barber.profilePhoto || barber.userId?.profilePhoto, bookingId, bookingDate, services, status, isExpired,
    saved, action, canRefreshStatus,
    canMessage: upcoming && status === 'CONFIRMED',
    awaitingReschedule: upcoming && status === 'PENDING_CUSTOMER_RESCHEDULE',
    canCancel: upcoming && cancellableStatus(status),
    canPay: upcoming && paymentOpen(booking),
    completedVisit: activeTab === 'past' && status === 'COMPLETED',
  };
}
