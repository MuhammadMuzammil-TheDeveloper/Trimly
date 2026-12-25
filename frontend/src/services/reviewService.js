import api from './api';

const isId = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
const validStars = n => Number.isInteger(n) && n >= 1 && n <= 5;
export const validReview = row => isId(row?._id) && validStars(row.rating) &&
  !row.deletedAt && (row.comment == null || typeof row.comment === 'string');

function auth(token) {
  if (!token) throw new Error('Please sign in to see reviews.');
  return { headers: { Authorization: 'Bearer ' + token } };
}

export function canEdit(review, now = Date.now()) {
  return validReview(review) && isId(review.bookingId) && review.canEdit === true &&
    Date.parse(review.editableUntil) > now;
}

// Past bookings already include the server's eligibility decision and saved review.
export function reviewAction(booking, now = Date.now()) {
  const id = booking?._id || booking?.bookingId;
  if (!isId(id) || (booking.statusId?.name || booking.status) !== 'COMPLETED') return null;
  if (booking.review) {
    return booking.canEditReview === true && booking.review.bookingId === id && canEdit(booking.review, now)
      ? 'edit' : null;
  }
  if (booking.canReview !== true) return null;
  if (booking.completedAt && !(now - Date.parse(booking.completedAt) <= 14 * 86400000)) return null;
  return 'create';
}

export function reviewDate(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return '';
  return new Date(value).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Karachi',
  });
}

export function ratingSummary(stats) {
  if (stats?.totalRatings === 0) return 'No ratings yet';
  if (!Number.isFinite(stats?.averageRating) || !Number.isInteger(stats?.totalRatings)) return 'Rating unavailable';
  return Number(stats.averageRating.toFixed(2)) + '/5 · ' + stats.totalRatings +
    (stats.totalRatings === 1 ? ' rating' : ' ratings');
}

const reviewService = {
  async submitReview({ bookingId, rating, comment = '' }, token, reviewId = null) {
    const config = auth(token);
    if (!isId(bookingId) || (reviewId !== null && !isId(reviewId)) ||
        !validStars(rating) || typeof comment !== 'string' || comment.length > 500) {
      throw new Error('Check the booking, rating and comment.');
    }
    const fields = { rating, comment: comment.trim() };
    const response = reviewId
      ? await api.patch('/api/reviews/' + reviewId, fields, config)
      : await api.post('/api/reviews', { bookingId, ...fields }, config);
    const saved = response.data?.data;
    if (response.data?.success !== true || !validReview(saved) || saved.bookingId !== bookingId ||
        (reviewId && saved._id !== reviewId) || saved.rating !== rating ||
        (saved.comment ?? '') !== fields.comment) {
      throw new Error('Could not confirm the saved review.');
    }
    return response.data;
  },

  async list(kind, id, token, page = 1, limit = 10) {
    const config = auth(token);
    if ((kind !== 'mine' && !isId(id)) || !Number.isInteger(page) || page < 1) {
      throw new Error('Invalid review selection.');
    }
    const params = { page, limit };
    let path;
    switch (kind) {
      case 'mine': path = '/api/customer/me/reviews'; break;
      case 'salon': path = '/api/customer/salons/' + id + '/reviews'; break;
      case 'barber': path = '/api/customer/barbers/' + id + '/reviews'; break;
      case 'owner':
        path = '/api/owner/reviews';
        params.branchId = id;
        break;
      default: throw new Error('Unknown review list.');
    }
    const { data: body } = await api.get(path, { ...config, params });
    const data = body?.data;
    const pagination = data?.pagination ?? data;
    if (body?.success !== true || !Array.isArray(data?.reviews) ||
        Number(pagination?.page) !== page || !Number.isSafeInteger(pagination.totalPages) ||
        pagination.totalPages < 0 ||
        // Rows on no page, or after the last one. An empty page there is fine: its last review may just have gone.
        (data.reviews.length > 0 && page > pagination.totalPages) || (kind === 'salon' && data.salonId !== id)) {
      throw new Error('Could not verify the review list.');
    }

    const reviews = new Map();
    for (const row of data.reviews) {
      if (row?.deletedAt) continue;
      if (!validReview(row) || (kind === 'mine' && !isId(row.bookingId)) ||
          ((kind === 'owner' || kind === 'salon') && row.branchId !== id)) {
        throw new Error('Could not verify the review list.');
      }
      // Do not carry customer identities, contacts or internal analysis into the UI.
      const item = { _id: row._id, rating: row.rating, comment: row.comment ?? '', createdAt: row.createdAt };
      if (kind === 'mine') Object.assign(item, {
        bookingId: row.bookingId, canEdit: row.canEdit, editableUntil: row.editableUntil,
      });
      reviews.set(item._id, item);
    }
    return {
      reviews: [...reviews.values()], page, limit, total: data.total ?? pagination.totalReviews,
      totalPages: pagination.totalPages, stats: data.stats,
    };
  },

  getBarberReviews: (id, token, page, limit) => reviewService.list('barber', id, token, page, limit),
};

export default reviewService;
