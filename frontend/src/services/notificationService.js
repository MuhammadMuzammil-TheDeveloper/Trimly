
import api from "./api";

const authHeader = (token) => ({
  headers: {
    Authorization: `Bearer ${token}`,
  },
});

const notificationService = {
  // GET NOTIFICATIONS
  getNotifications: async (token, page = 1, limit = 20) => {
    const response = await api.get(
      `/api/notifications?page=${page}&limit=${limit}`,
      authHeader(token)
    );

    return response.data;
  },

  // GET UNREAD COUNT
  getUnreadCount: async (token) => {
    const response = await api.get(
      "/api/notifications/unread-count",
      authHeader(token)
    );

    return response.data;
  },

  // MARK ONE AS READ
  markAsRead: async (notificationId, token) => {
    const response = await api.patch(
      `/api/notifications/${notificationId}/read`,
      {},
      authHeader(token)
    );

    return response.data;
  },

  // MARK ALL AS READ
  markAllAsRead: async (token) => {
    const response = await api.patch(
      "/api/notifications/read-all",
      {},
      authHeader(token)
    );

    return response.data;
  },

  // REGISTER EXPO PUSH TOKEN
  registerPushToken: async (token, platform, authToken) => {
    const response = await api.post(
      "/api/notifications/push-token",
      {
        token,
        platform,
      },
      authHeader(authToken)
    );

    return response.data;
  },

  // REMOVE EXPO PUSH TOKEN
  removePushToken: async (token, authToken) => {
    const response = await api.delete(
      "/api/notifications/push-token",
      {
        ...authHeader(authToken),
        data: { token },
      }
    );

    return response.data;
  },
};

export default notificationService;
