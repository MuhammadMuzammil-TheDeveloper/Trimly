import bookingService from './bookingService';
import { statusOf } from '../utils/responseUtils';

const ACTIVE = ['PENDING', 'PENDING_BARBER', 'PENDING_CUSTOMER', 'PENDING_BARBER_APPROVAL',
  'PENDING_CUSTOMER_RESCHEDULE', 'CONFIRMED', 'IN_PROGRESS'];

// After an unanswered submission, look for what it may have created.
export const findExisting = async (token, current = () => true) => {
  const queue = await bookingService.getMyQueue(token);
  if (!current() || queue?.success !== true || queue.data === undefined) throw new Error('Unable to check');
  if (queue.data !== null) return true;

  // "No active booking" is only true after every page was read consistently.
  const seen = new Set();
  let pages = 1;
  let total;
  for (let page = 1; page <= pages; page += 1) {
    const list = await bookingService.getAllBookings(token, page, 100);
    if (!current() || !Array.isArray(list?.bookings) || !Number.isInteger(list.total) ||
        list.total < 0 || list.totalPages !== Math.ceil(list.total / 100)) throw new Error('Unable to check');
    if (list.bookings.some(booking => ACTIVE.includes(statusOf(booking)))) return true;
    if (!Number.isInteger(list.totalPages) || list.page !== page ||
        (page > 1 && (list.totalPages !== pages || list.total !== total))) throw new Error('Unable to check');
    pages = list.totalPages;
    total = list.total;
    for (const booking of list.bookings) {
      const id = booking._id || booking.bookingId;
      if (!id || !statusOf(booking) || seen.has(id)) throw new Error('Unable to check');
      seen.add(id);
    }
    if (pages > 50) throw new Error('Unable to check');
  }
  if (seen.size !== total) throw new Error('Unable to check');
  return false;
};
