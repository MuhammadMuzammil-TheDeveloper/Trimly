import bookingService from './bookingService';
import { reviewAction, validReview } from './reviewService';
import useAuthStore from '../store/useAuthStore';
import { idOf } from '../utils/bookingUtils';

const PAGES = 3;
const WINDOW = 14 * 86400000;
const FIELDS = ['completedAt', 'review', 'canReview', 'canEditReview'];

// The booking a review request named, with its salon and customer. The detail route already reads only
// the signed-in customer's bookings; a customer id in the reply still has to agree.
const matches = (row, notice) => idOf(row) === notice.bookingId && idOf(row.branchId) === notice.branchId &&
  (row.customerId == null || idOf(row.customerId) === notice.account);

// The one status the row names, or null when it names none or two different ones.
function statusOf(row) {
  const status = row.statusId?.name ?? row.status;
  return typeof status === 'string' && (row.status == null || row.status === status) ? status : null;
}

// What the server allows for a verified booking. Missing or contradictory answers allow nothing.
function assess(row) {
  const status = statusOf(row);
  if (!status) return 'unverified';
  if (status !== 'COMPLETED') return 'notDone';
  const { review, canReview, canEditReview, completedAt } = row;
  if (typeof canReview !== 'boolean' || typeof canEditReview !== 'boolean') return 'unverified';
  const action = reviewAction(row);
  // Only null says there is no review yet.
  if (review !== null) {
    if (!validReview(review) || review.bookingId !== idOf(row) || canReview || review.canEdit !== canEditReview ||
        (canEditReview && !Number.isFinite(Date.parse(review.editableUntil)))) return 'unverified';
    return action === 'edit' ? 'edit' : 'locked';
  }
  const finished = Date.parse(completedAt);
  if (canEditReview || !Number.isFinite(finished)) return 'unverified';
  if (canReview) return action === 'create' ? 'create' : 'unverified';
  return Date.now() - finished > WINDOW ? 'closed' : 'refused';
}

// The rows of one past page, or null when the reply does not have the agreed shape.
function pastRows(list, page) {
  const { bookings, totalPages } = list ?? {};
  if (!Array.isArray(bookings) || !Number.isSafeInteger(totalPages) || totalPages < 0 ||
      (list.page != null && list.page !== page) || (bookings.length && totalPages < page)) return null;
  return bookings;
}

// Reads the requested visit again and says what the customer can do with it:
//   create, edit                            the server allows writing
//   locked, closed, refused, notDone, missing   verified, nothing to write
//   withheld                                not this customer's visit at this salon, or access refused
//   unverified, failed                      not known; can be tried again
// readPast lets the caller share a page it is already loading. live() ends the search early.
export async function findVisit(notice, readPast, live) {
  const token = () => useAuthStore.getState().token;
  let booking;
  try {
    booking = await bookingService.getBooking(notice.bookingId, token());
  } catch (error) {
    const status = error.response?.status;
    return { outcome: status === 404 ? 'missing' : status === 403 ? 'withheld' : 'failed' };
  }
  if (!matches(booking, notice)) return { outcome: 'withheld' };
  const outcome = assess(booking);
  // A reply with any of the review fields is the server's answer, so there is nothing to look up elsewhere.
  if (statusOf(booking) !== 'COMPLETED' || FIELDS.some(name => booking[name] !== undefined)) return { outcome, booking };

  // Today's detail reply has no review fields; the past list has them on every row.
  for (let page = 1; page <= PAGES && live(); page++) {
    let list;
    try {
      list = await readPast(page, token());
    } catch (error) {
      return error.response?.status === 403 ? { outcome: 'withheld' } : { outcome: 'unverified', booking };
    }
    const rows = pastRows(list, page);
    if (!rows) break;
    const row = rows.find(item => idOf(item) === notice.bookingId);
    if (row) {
      if (!matches(row, notice)) return { outcome: 'withheld' };
      // The row has to stand on its own, with the same status. Only then are its review fields used.
      const answer = statusOf(row) === 'COMPLETED' ? assess(row) : 'unverified';
      if (answer === 'unverified') break;
      return { outcome: answer, booking: { ...booking, ...Object.fromEntries(FIELDS.map(name => [name, row[name]])) } };
    }
    if (list.totalPages <= page) break;
  }
  return { outcome: 'unverified', booking };
}
