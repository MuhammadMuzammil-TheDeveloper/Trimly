
import api from './api';

const authHeader = (token) => ({
  headers: {
    Authorization: `Bearer ${token}`,
  },
});

const chatService = {

  // START OR RETRIEVE CONVERSATION
  startChat: async (bookingId, token) => {
    const response = await api.post(
      `/api/chat/${bookingId}`,
      {},
      authHeader(token)
    );
    return response.data;
  },

  // CONVERSATION LIST API
  getMyConversations: async (token) => {
    const response = await api.get(
      '/api/chat/my-conversations',
      authHeader(token)
    );
    return response.data;
  },

  // CHAT HISTORY API
  getMessages: async (bookingId, params = {}, token) => {
    const response = await api.get(
      `/api/chat/${bookingId}/messages`,
      {
        ...authHeader(token),
        params,
      }
    );
    return response.data;
  },

  // SEND MESSAGE API
  sendMessage: async (bookingId, messageData, token) => {
    const response = await api.post(
      `/api/chat/${bookingId}/messages`,
      messageData,
      authHeader(token)
    );
    return response.data;
  },

  // CHECK CHAT ACCESS API
  getChatAccess: async (bookingId, token) => {
    const response = await api.get(
      `/api/chat/${bookingId}/access`,
      authHeader(token)
    );
    return response.data;
  },

  // BOOKING DETAILS API
  getBookingDetails: async (bookingId, token) => {
    const response = await api.get(
      `/api/chat/${bookingId}/booking-details`,
      authHeader(token)
    );
    return response.data;
  },

  // MARK MESSAGES AS READ API
  markAsRead: async (bookingId, token) => {
    const response = await api.patch(
      `/api/chat/${bookingId}/read`,
      {},
      authHeader(token)
    );
    return response.data;
  },
};

export default chatService;