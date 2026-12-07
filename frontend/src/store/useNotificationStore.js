
import { create } from 'zustand';

import useAuthStore from './useAuthStore';
import notificationService from '../services/notificationService';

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

      const data = res.data;
      const newNotifications = data?.notifications || [];

      set((state) => ({
        notifications: append
          ? [...state.notifications, ...newNotifications]
          : newNotifications,

        currentPage: data?.pagination?.page || page,
        totalPages: data?.pagination?.totalPages || 1,
        totalNotifications: data?.pagination?.total || 0,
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

      set({ notificationError: message });

      return {
        success: false,
        error: message,
      };
    } finally {
      set({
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

    set({ unreadCountLoading: true });

    try {
      const res = await notificationService.getUnreadCount(token);

      const count = res.data?.unreadCount || 0;

      set({ unreadCount: count });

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
      set({ unreadCountLoading: false });
    }
  },

  // PATCH /api/notifications/:notificationId/read
  markAsRead: async (notificationId) => {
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

    if (!notification || notification.isRead) {
      return { success: true };
    }

    try {
      await notificationService.markAsRead(
        notificationId,
        token
      );

      set((state) => ({
        notifications: state.notifications.map((item) =>
          item._id === notificationId
            ? { ...item, isRead: true, readAt: new Date().toISOString() }
            : item
        ),

        unreadCount: Math.max(0, state.unreadCount - 1),
      }));

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: getError(error, 'Unable to mark notification as read.'),
      };
    }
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
      await notificationService.markAllAsRead(token);

      set((state) => ({
        notifications: state.notifications.map((item) => ({
          ...item,
          isRead: true,
          readAt: item.readAt || new Date().toISOString(),
        })),

        unreadCount: 0,
      }));

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: getError(error, 'Unable to mark all notifications as read.'),
      };
    }
  },
  // ADD REAL-TIME NOTIFICATION
  // ADD REAL-TIME NOTIFICATION
  addNotification: (notification) => {
    if (!notification?._id) return;

    set((state) => {
      const alreadyExists = state.notifications.some(
        (item) => String(item._id) === String(notification._id)
      );

      if (alreadyExists) return state;

      return {
        notifications: [
          notification,
          ...state.notifications,
        ],

        unreadCount: notification.isRead
          ? state.unreadCount
          : state.unreadCount + 1,

        totalNotifications: state.totalNotifications + 1,
      };
    });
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

export default useNotificationStore;
