
import { create } from 'zustand';

import useAuthStore from './useAuthStore';
import notificationService from '../services/notificationService';
import { accountId, opensOwnerReviews, routeForNotice } from '../utils/noticeRoute';

const account = state => state.isAuthenticated && (state.user?._id || state.user?.id);
let session = 0;
let feed = 0;
let badge = 0;
let change = 0;
const pending = new Set();
// Several alerts can share a salon or a booking, and an aggregate has neither booking nor review. The stored row goes
// through the same checks as a tap, with the roles held now: every copy of an ID, the account and the role must
// agree. Then it has to name exactly what was opened, where missing only matches missing.
const sameAlert = (row, notice) => {
  const { user } = useAuthStore.getState();
  const route = routeForNotice(row, user?.roles, accountId(user));
  if (!opensOwnerReviews(route)) return false;
  const { feedbackAlert, ...ids } = route[1].params;
  const stored = { ...feedbackAlert, ...ids };
  return ['alertId', 'branchId', 'reviewId', 'bookingId', 'notificationId', 'account'].every(key => stored[key] === notice[key]);
};
const time = row => Date.parse(row.sentAt || row.createdAt) || 0;
function mergePage(first, next) {
  const items = new Map();
  for (const row of [...first, ...next]) {
    if (!row?._id) continue;
    const prev = items.get(row._id);
    if (!prev || time(row) > time(prev) ||
        (time(row) === time(prev) && row.isRead)) items.set(row._id, row);
  }
  return [...items.values()].sort((a, b) => time(b) - time(a));
}

// Error helper
const getError = (error, fallback) =>
  error.response?.data?.error?.message ||
  error.response?.data?.message ||
  error.message ||
  fallback;

const useNotificationStore = create((set, get) => ({
  // Notification state
  notifications: [],
  unreadCount: 0,

  // Pagination
  currentPage: 1,
  totalPages: 1,
  totalNotifications: 0,
  limit: 20,

  // Loading states
  notificationsLoading: false,
  notificationsRefreshing: false,
  loadingMore: false,
  unreadCountLoading: false,

  // Error state
  notificationError: null,

  // GET /api/notifications
  fetchNotifications: async (page = 1, append = false) => {
    const request = ++feed;
    const started = change;
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({
      ...(append
        ? { loadingMore: true }
        : { notificationsLoading: true }),

      notificationError: null,
    });

    try {
      const res = await notificationService.getNotifications(
        token,
        page,
        get().limit
      );

      if (request !== feed) return { success: false };
      const data = res.data;
      const newNotifications = data?.notifications || [];

      set((state) => ({
        notifications: mergePage(append || started !== change ? state.notifications : [], newNotifications),

        currentPage: data?.pagination?.page || page,
        totalPages: data?.pagination?.totalPages || 1,
        totalNotifications: started !== change ? state.totalNotifications : data?.pagination?.total || 0,
      }));

      return {
        success: true,
        data,
      };
    } catch (error) {
      const message = getError(
        error,
        'Unable to load notifications.'
      );

      if (request === feed) set({ notificationError: message });

      return {
        success: false,
        error: message,
      };
    } finally {
      if (request === feed) set({
        notificationsLoading: false,
        notificationsRefreshing: false,
        loadingMore: false,
      });
    }
  },

  // Pull to refresh
  refreshNotifications: async () => {
    set({
      notificationsRefreshing: true,
    });

    return get().fetchNotifications(1, false);
  },

  // Load next page
  loadMoreNotifications: async () => {
    const {
      currentPage,
      totalPages,
      loadingMore,
      notificationsLoading,
    } = get();

    if (
      loadingMore ||
      notificationsLoading ||
      currentPage >= totalPages
    ) {
      return {
        success: false,
        error: 'No more notifications to load.',
      };
    }

    return get().fetchNotifications(currentPage + 1, true);
  },

  // GET /api/notifications/unread-count
  fetchUnreadCount: async () => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    const request = ++badge;
    set({ unreadCountLoading: true });

    try {
      const res = await notificationService.getUnreadCount(token);

      const count = res.data?.unreadCount || 0;

      if (request === badge) set({ unreadCount: count });

      return {
        success: true,
        data: count,
      };
    } catch (error) {
      return {
        success: false,
        error: getError(
          error,
          'Unable to load unread notification count.'
        ),
      };
    } finally {
      if (request === badge) set({ unreadCountLoading: false });
    }
  },

  // PATCH /api/notifications/:notificationId/read
  markAsRead: async (notificationId) => {
    if (!/^[a-f0-9]{24}$/i.test(notificationId)) return { success: false };
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    const notification = get().notifications.find(
      (item) => item._id === notificationId
    );

    if (notification?.isRead || pending.has(notificationId)) return { success: true };
    const scope = session;
    pending.add(notificationId);
    try {
      const result = await notificationService.markAsRead(notificationId, token);
      const saved = result?.data;
      if (scope !== session || result?.success !== true || saved?._id !== notificationId ||
          !saved?.isRead || (saved.userId && saved.userId !== account(useAuthStore.getState()))) {
        return { success: false };
      }
      ++change;
      set(state => ({
        notifications: state.notifications.map(row =>
          row._id === notificationId && time(row) <= time(saved)
            ? { ...row, isRead: true, readAt: saved.readAt } : row),
      }));
      return { success: true };
    } catch (error) {
      if (scope === session && error.response?.status === 404) get().refreshNotifications();
      return { success: false, error: getError(error, 'Unable to mark notification as read.') };
    } finally {
      if (scope === session) {
        pending.delete(notificationId);
        get().fetchUnreadCount();
      }
    }
  },

  // For a notice opened outside the inbox, whose row may not be loaded yet. Only the exact
  // notice that was opened is marked, never a later delivery that reused its id.
  markOpened: async (notice) => {
    const find = () => get().notifications.find((item) => item._id === notice.notificationId);
    if (!find()) await get().fetchNotifications(1, false);
    const row = find();
    if (!row || row.userId !== notice.account || notice.account !== account(useAuthStore.getState()) ||
        row.type !== notice.type || (notice.type === 'REVIEW_NEGATIVE' ? !sameAlert(row, notice)
          : (row.bookingId?._id || row.bookingId) !== notice.bookingId) ||
        (notice.branchId && row.data?.branchId !== notice.branchId) ||
        // A missing or unreadable time is NaN, which equals nothing.
        Date.parse(row.sentAt) !== Date.parse(notice.sentAt)) {
      return { success: false };
    }
    return get().markAsRead(row._id);
  },

  // PATCH /api/notifications/read-all
  markAllAsRead: async () => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    try {
      const scope = session;
      const before = change;
      const response = await notificationService.markAllAsRead(token);
      if (scope !== session || response?.success !== true) return { success: false };
      if (before !== change) {
        get().refreshNotifications();
        get().fetchUnreadCount();
        return { success: true };
      }
      ++change;
      ++badge;

      set((state) => ({
        notifications: state.notifications.map((item) => ({
          ...item,
          isRead: true,
          readAt: item.readAt || new Date().toISOString(),
        })),

        unreadCount: 0,
        unreadCountLoading: false,
      }));

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: getError(error, 'Unable to mark all notifications as read.'),
      };
    }
  },
  // A repeated proposal updates the same notification document.
  addNotification: row => {
    const owner = account(useAuthStore.getState());
    if (!owner || !row?._id || row.userId !== owner) return;
    const old = get().notifications.find(item => item._id === row._id);
    if (old && time(row) <= time(old)) return;
    ++change;
    set(state => ({
      notifications: mergePage([row], state.notifications),
      totalNotifications: state.totalNotifications + (old ? 0 : 1),
    }));
    // The same delivery can also arrive over Expo. Reconcile with the server.
    get().fetchUnreadCount();
  },
  // Reset notification state
  reset: () =>
    set({
      notifications: [],
      unreadCount: 0,

      currentPage: 1,
      totalPages: 1,
      totalNotifications: 0,

      notificationsLoading: false,
      notificationsRefreshing: false,
      loadingMore: false,
      unreadCountLoading: false,

      notificationError: null,
    }),
}));

useAuthStore.subscribe((state, previous) => {
  if (account(state) === account(previous)) return;
  ++session;
  ++change;
  ++feed;
  ++badge;
  pending.clear();
  useNotificationStore.getState().reset();
});

export default useNotificationStore;
