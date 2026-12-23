// Customer–barber chat rules as the backend applies them (chatService.getChatPermissions):
// CONFIRMED can read and send, COMPLETED is read-only, every other status has no chat.

export const TAB_UPCOMING = 'UPCOMING';
export const TAB_COMPLETED = 'COMPLETED';
export const MESSAGE_MAX = 1000;

const idOf = value => String(value?._id ?? value ?? '');

// Which inbox tab a conversation belongs to. Null hides it: only a readable CONFIRMED or
// COMPLETED booking has a chat, and a missing or unknown status is never guessed.
export function chatTab(item) {
  if (item?.canRead !== true) return null;
  const status = item.bookingId?.status;
  if (status === 'CONFIRMED') return TAB_UPCOMING;
  return status === 'COMPLETED' ? TAB_COMPLETED : null;
}

// The other person in a conversation. A participant the server no longer lists is never shown.
export function otherParticipant(item, me) {
  return (item?.participants || []).find(person => idOf(person) && idOf(person) !== String(me)) || null;
}

// The appointment code is the customer's proof at the salon. Only the booking's customer sees it.
export function visibleCode(details, me) {
  if (!details?.appointmentCode || !me) return null;
  return idOf(details.customer) === String(me) ? details.appointmentCode : null;
}

// Search covers the other person's name and the last message, never the appointment code.
export function matchesSearch(item, me, query) {
  const text = String(query || '').trim().toLowerCase();
  if (!text) return true;
  const name = String(otherParticipant(item, me)?.name || '').toLowerCase();
  return name.includes(text) || String(item?.lastMessage || '').toLowerCase().includes(text);
}

// Booking events that can add, move, close or reopen a chat. The server sends no chat
// event for these, so the inbox and an open chat read their access again.
export const CHAT_CHANGES = [
  'BOOKING_CONFIRMED', 'BOOKING_COMPLETED', 'BOOKING_NO_SHOW',
  'BOOKING_CANCELLED', 'BOOKING_CANCELLED_BY_SALON', 'BOOKING_AUTO_CANCELLED', 'OFF_PEAK_CANCELLED',
  'BOOKING_SUBSTITUTED', 'BOOKING_ASSIGNED', 'BOOKING_REASSIGNED',
  'RESCHEDULE_ACCEPTED', 'RESCHEDULE_REJECTED',
];

export const changesChat = type => CHAT_CHANGES.includes(String(type || '').toUpperCase());

// Errors from a send that mean the chat itself changed, not that the message failed.
export const ACCESS_CHANGED = ['CHAT_NOT_AVAILABLE', 'CHAT_ACCESS_DENIED', 'CHAT_READ_ONLY'];

const messageId = message => String(message?._id ?? '');

// The server already returns each page oldest first. Keep that order and one copy of each.
export function mergeOlder(current, older) {
  const seen = new Set((current || []).map(messageId));
  const add = (older || []).filter(message => {
    const id = messageId(message);
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  return [...add, ...(current || [])];
}

// Adds the newest page after a lost connection. Null means more than one page was missed,
// so the messages on screen no longer connect to it.
export function mergeLatest(current, page) {
  const latest = mergeOlder([], page);
  const ids = new Set(latest.map(messageId));
  const start = (current || []).findIndex(message => ids.has(messageId(message)));
  if (start < 0) return current?.length ? null : latest;
  // A live message can arrive before the page that was read earlier; it stays last.
  const live = current.slice(start).filter(message => !ids.has(messageId(message)));
  return [...current.slice(0, start), ...latest, ...live];
}

export function hasOlder(pagination) {
  const page = Number(pagination?.page);
  const pages = Number(pagination?.totalPages);
  return Number.isInteger(page) && Number.isInteger(pages) && page < pages;
}

export const ACCESS_MESSAGES = {
  NOT_CONFIRMED: 'Chat opens once the booking is confirmed. It closes while the service is in progress and after a cancellation, and the history returns as read-only once the visit is completed.',
  NOT_PARTICIPANT: 'This booking is no longer yours. The salon may have assigned it to another barber.',
  BOOKING_NOT_FOUND: 'This booking could not be found.',
  NO_CONVERSATION: 'There are no messages for this booking.',
};
