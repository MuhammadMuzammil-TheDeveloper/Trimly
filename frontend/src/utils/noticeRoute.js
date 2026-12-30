import { supports } from './featureFlags';
import { nextOrder } from './order';

const bookingEvents = [
  'RESCHEDULE_REQUESTED', 'RESCHEDULE_EXPIRED', 'RESCHEDULE_FAILED',
  'BOOKING_ACCEPTED', 'BOOKING_NO_SHOW', 'BOOKING_COMPLETED',
  'BOOKING_CONFIRMED', 'APPOINTMENT_REMINDER_1H', 'QUEUE_PROMOTED',
  // A refused or lapsed request opens its current state without replaying a booking.
  'BOOKING_REJECTED', 'BOOKING_TIMEOUT', 'OFF_PEAK_REJECTED', 'OFF_PEAK_CANCELLED',
  // The salon or the barber changed or ended the appointment.
  'BOOKING_SUBSTITUTED', 'BOOKING_CANCELLED_BY_SALON', 'RESCHEDULE_ACCEPTED', 'RESCHEDULE_REJECTED',
];
// Owner notices that need the owner to act on one booking.
const ownerActions = ['SUBSTITUTE_NEEDED'];
const barberRequests = ['OFF_PEAK_REQUEST', 'BOOKING_REQUEST', 'NEW_BOOKING_REQUEST', 'BOOKING_PENDING'];
// Booking changes that still belong to this barber. BOOKING_REASSIGNED is left out on purpose:
// the booking has moved to another barber, so the barber's own detail route would not find it.
const barberChanges = ['BOOKING_CANCELLED', 'BOOKING_ASSIGNED', 'BOOKING_CANCELLED_BY_SALON', 'BOOKING_CONFIRMED'];
// In the same order RootNavigator uses to choose a home screen.
const supportedRoles = ['SALON_OWNER', 'BARBER', 'CUSTOMER'];
export const roleRoots = { Owner: 'SALON_OWNER', Barber: 'BARBER', Customer: 'CUSTOMER' };

export const validId = id => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id);
export const accountId = user => user?._id || user?.id;

function readId(value) {
  return value?._id ?? value;
}

// null means ignore the event. A null role means the sender did not name one.
function checkRecipient(data, roles, account) {
  if (!account || !data || !Array.isArray(roles)) return null;
  const extra = data.data;
  const named = [data.recipientRole, extra?.recipientRole].filter(role => role != null);
  const role = named[0] ?? null;
  if (named.some(value => value !== role || !roles.includes(value) ||
      !supportedRoles.includes(value))) return null;
  for (const id of [data.userId, data.recipientId, data.recipientUserId,
    extra?.userId, extra?.recipientId, extra?.recipientUserId]) {
    if (id != null && readId(id) !== account) return null;
  }
  return { role };
}

function inboxRoute(role) {
  if (role === 'SALON_OWNER') {
    return ['Owner', { screen: 'Notifications', initial: false }];
  }
  return [role === 'BARBER' ? 'Barber' : 'Customer', { screen: 'Notifications', initial: false }];
}

// An owner who is also a barber: the notice type says which side it is for when the sender did not.
// Booking changes reach this account as the barber, since it is not a customer account.
function sideOfType(type, roles) {
  if (!roles.includes('SALON_OWNER') || !roles.includes('BARBER') || roles.includes('CUSTOMER')) return null;
  if (ownerActions.includes(type) || String(type).startsWith('OWNER_')) return 'SALON_OWNER';
  if (barberRequests.includes(type) || barberChanges.includes(type) || bookingEvents.includes(type)) return 'BARBER';
  return null;
}

export const isLoyaltyNotice = data => supports('m7Notices') && data?.type === 'LOYALTY_EARNED';
export const isReviewRequest = data => supports('m7Notices') && data?.type === 'REVIEW_REQUESTED';

// A trend in one salon's reviews, for its owner. Classification, thresholds and cooldown belong to the server.
export const isFeedbackAlert = data => supports('m7Notices') && data?.type === 'REVIEW_NEGATIVE';

// Both open a customer tab, so the tab and the action in its params tell them apart.
const tabParams = (route, tab) => (route?.[0] === 'Customer' && route[1]?.screen === 'CustomerTabs' &&
  route[1].params?.screen === tab ? route[1].params.params : undefined);
export const opensRewards = route => tabParams(route, 'Profile')?.params?.openRewards === true;
export const opensReview = route => tabParams(route, 'Bookings')?.openReview === true;
export const opensOwnerReviews = route => route?.[0] === 'Owner' && route[1]?.screen === 'OwnerReviews' &&
  !!route[1].params?.feedbackAlert;
// Which unsaved forms the route would close, if any.
export const closesForms = route => (opensRewards(route) ? 'rewards' : opensReview(route) ? 'review'
  : opensOwnerReviews(route) ? 'ownerReviews' : null);

// The full form the server sends. Date.parse alone also accepts values such as "1".
const isoTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(value);

// Loyalty and review notices belong to the customer side only and feedback alerts to the owner side, so the sender
// must name that role and the account. A stored row does it in userId and data.recipientRole. A push does it in
// recipientId and recipientRole. checkRecipient has refused contradictions.
function roleTarget(data, account, expected) {
  const extra = data.data;
  const isRow = data._id != null;
  const role = isRow ? extra?.recipientRole : data.recipientRole;
  const recipient = isRow ? data.userId : data.recipientId;
  if (role !== expected || recipient == null || !isoTime(data.sentAt)) return null;
  const named = [data._id, data.notificationId, extra?.notificationId].filter(value => value != null);
  if (!validId(named[0]) || named.some(value => value !== named[0]) ||
      (extra?.type != null && extra.type !== data.type)) return null;
  return { type: data.type, account, notificationId: named[0], sentAt: new Date(data.sentAt).toISOString() };
}
const customerTarget = (data, account, bookingId) => {
  const target = roleTarget(data, account, 'CUSTOMER');
  return target && { ...target, bookingId };
};

// A stored row carries the award, a push never does.
function loyaltyTarget(data, account, bookingId) {
  if (!isLoyaltyNotice(data)) return null;
  const points = data.data?.pointsAwarded;
  if (data._id != null && !(Number.isSafeInteger(points) && points > 0)) return null;
  const target = customerTarget(data, account, bookingId);
  return target && { ...target, order: nextOrder() };
}

// The salon is in data on a stored row and at the top level of a push, like the role. branchId is null
// when two places disagree.
function reviewTarget(data, account, bookingId, branchId) {
  if (!isReviewRequest(data) || !branchId || data.bookingId == null) return null;
  if ((data._id != null ? data.data?.branchId : data.branchId) == null) return null;
  const target = customerTarget(data, account, bookingId);
  return target && { ...target, branchId };
}

// The server chooses the format of an alert ID, so only its shape as one printable token is checked.
const validAlertId = value => typeof value === 'string' && /^\S{1,200}$/.test(value);

// The salon and the alert are required and never guessed. The booking is only an anchor and may be absent, but a
// value that is there must be a real one. An unreadable review ID just means there is no review to look for.
function feedbackTarget(data, account, branchId) {
  if (!isFeedbackAlert(data) || !branchId) return null;
  const extra = data.data;
  const from = data._id != null ? extra : data;
  // undefined: not given. null: given twice with different values.
  const agreed = key => {
    const named = [data[key], extra?.[key]].filter(value => value != null).map(readId);
    return named.length ? (named.every(value => value === named[0]) ? named[0] : null) : undefined;
  };
  const alertId = agreed('alertId'), bookingId = agreed('bookingId'), reviewId = agreed('reviewId');
  if (from?.branchId == null || from.alertId == null || !validAlertId(alertId) || reviewId === null ||
      (bookingId !== undefined && !validId(bookingId))) return null;
  const target = roleTarget(data, account, 'SALON_OWNER');
  if (!target) return null;
  const { notificationId, ...context } = target;
  return { branchId, alertId, notificationId, ...(validId(reviewId) && { reviewId }),
    feedbackAlert: { ...context, ...(bookingId && { bookingId }) } };
}

// Inbox rows and Expo data carry the same event in different envelopes.
export function routeForNotice(data, roles, account, inboxOnly = false) {
  const recipient = checkRecipient(data, roles, account);
  if (!recipient) return null;
  const extra = data.data;
  const role = recipient.role ?? (roles.length === 1 ? roles[0] : sideOfType(data.type, roles));
  if (!role) return null;

  // For BREAK_OVER and queue failures the backend puts a non-booking ID in bookingId.
  const bookingId = readId(data.bookingId ?? extra?.bookingId);
  const validBooking = !inboxOnly && validId(bookingId) &&
    (extra?.bookingId == null || readId(extra.bookingId) === bookingId) &&
    bookingId !== readId(data.queueId) && bookingId !== readId(extra?.queueId);
  const notificationId = data._id ?? data.notificationId;
  const target = { bookingId, account };
  if (validId(notificationId) && !data.isRead) {
    target.notificationId = notificationId;
    if (typeof data.sentAt === 'string' && Number.isFinite(Date.parse(data.sentAt))) {
      target.sentAt = new Date(data.sentAt).toISOString();
    }
  }
  const isBooking = validBooking && bookingEvents.includes(data.type);
  // SUBSTITUTE_NEEDED, REVIEW_REQUESTED and REVIEW_NEGATIVE name the salon. Two different values are not trusted;
  // the owner screens still check the salon against the signed-in owner's own list before using it.
  const named = [data.branchId, extra?.branchId].filter(value => value != null).map(readId);
  const branchId = named.length && named.every(id => id === named[0]) && validId(named[0]) ? named[0] : null;

  if (role === 'BARBER') {
    return validBooking && (barberRequests.includes(data.type) || barberChanges.includes(data.type))
      ? ['Barber', { screen: 'BookingRequestDetails', initial: false, params: target }]
      : ['Barber', { screen: 'Notifications', initial: false }];
  }
  if (role === 'SALON_OWNER') {
    // Routed by salon, never by booking. pop returns to a reviews screen that is already open.
    const params = inboxOnly ? null : feedbackTarget(data, account, branchId);
    if (params) return ['Owner', { screen: 'OwnerReviews', pop: true, initial: false, params }];
    // The notice names the booking but not the salon; the inbox finds the salon before opening it.
    return validBooking && ownerActions.includes(data.type)
      ? ['Owner', { screen: 'Notifications', initial: false, params: { ownerBooking: { ...target, ...(branchId && { branchId }), type: data.type } } }]
      : inboxRoute(role);
  }
  if (role !== 'CUSTOMER') return null;
  const loyaltyNotice = validBooking ? loyaltyTarget(data, account, bookingId) : null;
  if (loyaltyNotice) {
    // pop returns to the screens already open instead of stacking a second set.
    return ['Customer', { screen: 'CustomerTabs', pop: true, params: { screen: 'Profile',
      params: { screen: 'CustomerProfile', pop: true, params: { openRewards: true, loyaltyNotice } } } }];
  }
  const reviewNotice = validBooking ? reviewTarget(data, account, bookingId, branchId) : null;
  if (reviewNotice) {
    return ['Customer', { screen: 'CustomerTabs', pop: true, params: { screen: 'Bookings',
      params: { focusBookingId: bookingId, tab: 'past', openReview: true, reviewNotice } } }];
  }
  return isBooking
    ? ['Customer', { screen: 'Notifications', initial: false, params: { appointment: target } }]
    : inboxRoute(role);
}

// An account with several roles and no named role can still open an inbox, never an appointment.
export function routeOrInbox(data, roles, account, { inboxOnly = false, currentRole } = {}) {
  const route = routeForNotice(data, roles, account, inboxOnly);
  if (route) return route;
  const recipient = checkRecipient(data, roles, account);
  if (!recipient || recipient.role !== null) return null;
  const role = supportedRoles.includes(currentRole) && roles.includes(currentRole)
    ? currentRole : supportedRoles.find(value => roles.includes(value));
  return role ? inboxRoute(role) : null;
}
