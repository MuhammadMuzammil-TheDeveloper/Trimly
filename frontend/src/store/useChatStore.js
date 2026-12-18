
import { create } from 'zustand';

import chatService from '../services/chatService';
import useAuthStore from './useAuthStore';

const getErrorMessage = (error) => {
  return (
    error.response?.data?.error?.message ||
    error.response?.data?.message ||
    error.message ||
    'Something went wrong.'
  );
};

const useChatStore = create((set, get) => ({
  // STATES

  conversations: [],
  messages: [],
  pagination: null,
  activeBookingId: null,

  conversationsLoading: false,
  chatLoading: false,
  sendingMessage: false,
  markingAsRead: false,

  chatError: null,

  chatAccess: null,
  bookingDetails: null,
  accessLoading: false,
  bookingDetailsLoading: false,
  bookingDetailsError: null,

  // CHECK CHAT ACCESS

  checkChatAccess: async (bookingId) => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({ accessLoading: true, chatAccess: null });

    try {
      const res = await chatService.getChatAccess(bookingId, token);

      set({ chatAccess: res.data, accessLoading: false });

      return {
        success: true,
        data: res.data,
      };
    } catch (error) {
      const errorMessage = getErrorMessage(error);

      set({ accessLoading: false, chatError: errorMessage });

      return {
        success: false,
        error: errorMessage,
      };
    }
  },

  // GET BOOKING DETAILS

  fetchBookingDetails: async (bookingId) => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({
      bookingDetailsLoading: true,
      bookingDetailsError: null,
    });

    try {
      const res = await chatService.getBookingDetails(bookingId, token);

      set({
        bookingDetails: res.data,
        bookingDetailsLoading: false,
      });

      return {
        success: true,
        data: res.data,
      };
    } catch (error) {
      const errorMessage = getErrorMessage(error);

      set({
        bookingDetailsLoading: false,
        bookingDetailsError: errorMessage,
      });

      return {
        success: false,
        error: errorMessage,
      };
    }
  },

  // GET MY CONVERSATIONS

  fetchMyConversations: async () => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({
      conversationsLoading: true,
      chatError: null,
    });

    try {
      const res = await chatService.getMyConversations(token);

      set({
        conversations: res.data,
        conversationsLoading: false,
      });

      return {
        success: true,
        data: res.data,
      };
    } catch (error) {
      const errorMessage = getErrorMessage(error);

      set({
        conversationsLoading: false,
        chatError: errorMessage,
      });

      return {
        success: false,
        error: errorMessage,
      };
    }
  },

  // START OR RETRIEVE CHAT

  startChat: async (bookingId) => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({ chatError: null });

    try {
      const res = await chatService.startChat(
        bookingId,
        token
      );

      set({
        activeBookingId: bookingId,
      });

      return {
        success: true,
        data: res.data,
      };
    } catch (error) {
      const errorMessage = getErrorMessage(error);

      set({ chatError: errorMessage });

      return {
        success: false,
        error: errorMessage,
      };
    }
  },

  // GET CHAT HISTORY
  fetchMessages: async (bookingId, params = {}) => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({
      chatLoading: true,
      chatError: null,
      activeBookingId: bookingId,
    });

    try {
      const res = await chatService.getMessages(
        bookingId,
        params,
        token
      );

      set({
        messages: res.data.messages,
        pagination: res.data.pagination,
        chatLoading: false,
      });

      return {
        success: true,
        data: res.data,
      };
    } catch (error) {
      const errorMessage = getErrorMessage(error);

      set({
        chatLoading: false,
        chatError: errorMessage,
      });

      return {
        success: false,
        error: errorMessage,
      };
    }
  },

  // ADD MESSAGE (REST / SOCKET)

  addMessage: (bookingId, newMessage) => {
    if (!newMessage) return;
    console.log('Adding message to store:', newMessage.text);
    console.log('Active booking:', get().activeBookingId);
    console.log('Incoming booking:', bookingId);
    set((state) => {
      if (state.activeBookingId !== bookingId) {
        return state;
      }

      const alreadyExists = state.messages.some(
        (message) =>
          String(message._id) === String(newMessage._id)
      );

      if (alreadyExists) {
        return state;
      }

      return {
        messages: [...state.messages, newMessage],
      };
    });
  },

  // SEND MESSAGE
  sendMessage: async (bookingId, messageData) => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({
      sendingMessage: true,
      chatError: null,
    });

    try {
      const res = await chatService.sendMessage(
        bookingId,
        messageData,
        token
      );

      const newMessage = res.data;

      get().addMessage(bookingId, newMessage);

      set({ sendingMessage: false });

      return {
        success: true,
        data: newMessage,
      };
    } catch (error) {
      const errorMessage = getErrorMessage(error);

      // Booking was completed while the chat was open: switch to read-only
      // instead of replacing the whole chat with an error.
      if (error.response?.data?.error?.code === 'CHAT_READ_ONLY') {
        set((state) => ({
          sendingMessage: false,
          chatAccess: state.chatAccess
            ? { ...state.chatAccess, canSend: false, canChat: false }
            : state.chatAccess,
        }));

        return {
          success: false,
          error: errorMessage,
        };
      }

      set({
        sendingMessage: false,
        chatError: errorMessage,
      });

      return {
        success: false,
        error: errorMessage,
      };
    }
  },

  // MARK MESSAGES AS READ

  markAsRead: async (bookingId) => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({ markingAsRead: true });

    try {
      const res = await chatService.markAsRead(
        bookingId,
        token
      );

      set((state) => ({
        markingAsRead: false,
        conversations: state.conversations.map((item) => {
          const itemBookingId =
            item.bookingId?._id || item.bookingId;

          return String(itemBookingId) === String(bookingId)
            ? { ...item, unreadCount: 0 }
            : item;
        }),
      }));

      return {
        success: true,
        data: res.data,
      };
    } catch (error) {
      const errorMessage = getErrorMessage(error);

      set({
        markingAsRead: false,
        chatError: errorMessage,
      });

      return {
        success: false,
        error: errorMessage,
      };
    }
  },

  updateConversationLastMessage: (
    bookingId,
    message,
    incrementUnread = false,
  ) => {
    let conversationFound = false;

    set((state) => {
      const updatedConversations = state.conversations.map((item) => {
        const itemBookingId = item.bookingId?._id || item.bookingId;

        if (String(itemBookingId) !== String(bookingId)) {
          return item;
        }

        conversationFound = true;

        return {
          ...item,
          lastMessage:
            message.text || (message.imageUrl ? 'Photo' : ''),
          lastMessageAt: message.createdAt,
          unreadCount:
            (item.unreadCount || 0) + (incrementUnread ? 1 : 0),
        };
      });

      updatedConversations.sort(
        (a, b) =>
          new Date(b.lastMessageAt || 0) -
          new Date(a.lastMessageAt || 0),
      );

      return {
        conversations: updatedConversations,
      };
    });

    return conversationFound;
  },

  // BOOKING CHAT STATUS CHANGED (socket: booking_chat_status_updated)
  applyChatStatusUpdate: (payload) => {
    if (!payload?.bookingId) return;

    set((state) => ({
      chatAccess:
        state.chatAccess &&
        String(state.chatAccess.bookingId) === String(payload.bookingId)
          ? {
              ...state.chatAccess,
              bookingStatus: payload.bookingStatus,
              canRead: payload.canRead,
              canSend: payload.canSend,
              canChat: payload.canSend,
            }
          : state.chatAccess,

      conversations: state.conversations.map((item) => {
        const itemBookingId = item.bookingId?._id || item.bookingId;

        if (String(itemBookingId) !== String(payload.bookingId)) {
          return item;
        }

        return {
          ...item,
          canRead: payload.canRead,
          canSend: payload.canSend,
          bookingId:
            typeof item.bookingId === 'object' && item.bookingId
              ? { ...item.bookingId, status: payload.bookingStatus }
              : item.bookingId,
        };
      }),
    }));
  },

  // CLEAR ACTIVE CHAT

  clearActiveChat: () => {
    set({
      messages: [],
      pagination: null,
      activeBookingId: null,
      chatError: null,
      chatAccess: null,
      bookingDetails: null,
      bookingDetailsError: null,
    });
  },

  // CLEAR CHAT ERROR

  clearChatError: () => {
    set({ chatError: null });
  },
}));

export default useChatStore;
