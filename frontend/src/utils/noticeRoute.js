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
const barberChanges = ['BOOKING_CANCELLED', 'BOOKING_ASSIGNED', 'BOOKING_CANCELLED_BY_SALON'];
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
  // SUBSTITUTE_NEEDED names the salon. Two different values are not trusted; the owner screens
  // still check the salon against the signed-in owner's own list before using it.
  const named = [data.branchId, extra?.branchId].filter(value => value != null).map(readId);
  const branchId = named.length && named.every(id => id === named[0]) && validId(named[0]) ? named[0] : null;

  if (role === 'BARBER') {
    return validBooking && (barberRequests.includes(data.type) || barberChanges.includes(data.type))
      ? ['Barber', { screen: 'BookingRequestDetails', initial: false, params: target }]
      : ['Barber', { screen: 'Notifications', initial: false }];
  }
  // The notice names the booking but not the salon; the inbox finds the salon before opening it.
  if (role === 'SALON_OWNER') {
    return validBooking && ownerActions.includes(data.type)
      ? ['Owner', { screen: 'Notifications', initial: false, params: { ownerBooking: { ...target, ...(branchId && { branchId }), type: data.type } } }]
      : inboxRoute(role);
  }
  if (role !== 'CUSTOMER') return null;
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
