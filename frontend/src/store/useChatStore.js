import { create } from 'zustand';

import chatService from '../services/chatService';
import useAuthStore from './useAuthStore';
import { ACCESS_CHANGED, mergeLatest, mergeOlder } from '../utils/chatRules';

const getErrorMessage = (error) => {
  return (
    error.response?.data?.error?.message ||
    error.response?.data?.message ||
    error.message ||
    'Something went wrong.'
  );
};

const errorCode = error => error?.response?.data?.error?.code;

// Every reply is applied only if the same account (and the same open chat) is still in front.
const session = () => {
  const state = useAuthStore.getState();
  return { token: state.token, account: state.user?._id || state.user?.id || null };
};
// The account decides, not the token: a refreshed access token must not drop a valid reply.
const same = start => {
  const now = session();
  return !!start.token && !!now.token && now.account === start.account;
};

const noToken = { success: false, error: 'Authentication token not found.' };

const emptyChat = {
  messages: [],
  pagination: null,
  activeBookingId: null,
  chatLoading: false,
  loadingOlder: false,
  sendingMessage: false,
  chatError: null,
  chatAccess: null,
  accessLoading: false,
  bookingDetails: null,
  bookingDetailsLoading: false,
  bookingDetailsError: null,
};

const useChatStore = create((set, get) => {
  const openChat = (start, bookingId) =>
    same(start) && String(get().activeBookingId) === String(bookingId);

  return {
    // STATES

    conversations: [],
    owner: null,
    conversationsLoading: false,
    // Kept apart from chatError, so a failed inbox refresh never covers an open chat.
    conversationsError: null,
    markingAsRead: false,
    ...emptyChat,

    // CHECK CHAT ACCESS

    checkChatAccess: async (bookingId) => {
      const start = session();
      if (!start.token) return noToken;

      set({ accessLoading: true, chatAccess: null, activeBookingId: bookingId });

      try {
        const res = await chatService.getChatAccess(bookingId, start.token);
        if (!openChat(start, bookingId)) return { success: false, stale: true };

        set({ chatAccess: res.data, accessLoading: false });

        return { success: true, data: res.data };
      } catch (error) {
        const errorMessage = getErrorMessage(error);
        if (openChat(start, bookingId)) set({ accessLoading: false, chatError: errorMessage });

        return { success: false, error: errorMessage };
      }
    },

    // Reads access and details again after a booking change, keeping the messages on screen.
    recheckChat: async (bookingId) => {
      const start = session();
      if (!start.token || !openChat(start, bookingId)) return { success: false };

      try {
        const res = await chatService.getChatAccess(bookingId, start.token);
        if (!openChat(start, bookingId)) return { success: false, stale: true };
        set({ chatAccess: res.data });
        if (res.data?.canRead) {
          get().fetchBookingDetails(bookingId);
          // The chat was opened while it was locked, so its history was never read.
          const { pagination, chatLoading, accessLoading } = get();
          if (!pagination && !chatLoading && !accessLoading) {
            const history = await get().fetchMessages(bookingId);
            if (history.success) get().markAsRead(bookingId);
          }
        }
        return { success: true, data: res.data };
      } catch (error) {
        return { success: false, error: getErrorMessage(error) };
      }
    },

    // GET BOOKING DETAILS

    fetchBookingDetails: async (bookingId) => {
      const start = session();
      if (!start.token) return noToken;

      set({ bookingDetailsLoading: true, bookingDetailsError: null });

      try {
        const res = await chatService.getBookingDetails(bookingId, start.token);
        if (!openChat(start, bookingId)) return { success: false, stale: true };

        set({ bookingDetails: res.data, bookingDetailsLoading: false });

        return { success: true, data: res.data };
      } catch (error) {
        const errorMessage = getErrorMessage(error);
        if (openChat(start, bookingId)) {
          set({ bookingDetailsLoading: false, bookingDetailsError: errorMessage });
        }

        return { success: false, error: errorMessage };
      }
    },

    // GET MY CONVERSATIONS

    fetchMyConversations: async () => {
      const start = session();
      if (!start.token) return noToken;

      // Another account's inbox is never shown while this one loads.
      if (get().owner !== start.account) {
        set({ conversations: [], owner: start.account });
      }
      set({ conversationsLoading: true, conversationsError: null });

      try {
        const res = await chatService.getMyConversations(start.token);
        if (!same(start)) return { success: false, stale: true };

        set({
          conversations: Array.isArray(res.data) ? res.data : [],
          owner: start.account,
          conversationsLoading: false,
        });

        return { success: true, data: res.data };
      } catch (error) {
        const errorMessage = getErrorMessage(error);
        if (same(start)) set({ conversationsLoading: false, conversationsError: errorMessage });

        return { success: false, error: errorMessage };
      }
    },

    // START OR RETRIEVE CHAT

    startChat: async (bookingId) => {
      const start = session();
      if (!start.token) return noToken;

      set({ chatError: null });

      try {
        const res = await chatService.startChat(bookingId, start.token);
        if (!same(start)) return { success: false, stale: true };

        set({ activeBookingId: bookingId });

        return { success: true, data: res.data };
      } catch (error) {
        const errorMessage = getErrorMessage(error);
        if (same(start)) set({ chatError: errorMessage });

        return { success: false, error: errorMessage };
      }
    },

    // GET CHAT HISTORY (newest page)
    fetchMessages: async (bookingId, params = {}) => {
      const start = session();
      if (!start.token) return noToken;

      set({ chatLoading: true, chatError: null, activeBookingId: bookingId });

      try {
        const res = await chatService.getMessages(bookingId, params, start.token);
        if (!openChat(start, bookingId)) return { success: false, stale: true };

        set({
          messages: res.data.messages || [],
          pagination: res.data.pagination || null,
          chatLoading: false,
        });

        return { success: true, data: res.data };
      } catch (error) {
        const errorMessage = getErrorMessage(error);
        if (openChat(start, bookingId)) set({ chatLoading: false, chatError: errorMessage });

        return { success: false, error: errorMessage };
      }
    },

    // Messages missed while the connection was down. The list stays on screen.
    refreshMessages: async (bookingId) => {
      const start = session();
      const { pagination, chatLoading } = get();
      if (!start.token || chatLoading || !pagination || !openChat(start, bookingId)) {
        return { success: false };
      }

      try {
        const res = await chatService.getMessages(
          bookingId, { page: 1, limit: pagination.limit }, start.token
        );
        if (!openChat(start, bookingId)) return { success: false, stale: true };

        set(state => {
          const merged = mergeLatest(state.messages, res.data.messages);
          return merged
            ? { messages: merged, pagination: { ...res.data.pagination, page: state.pagination?.page || 1 } }
            : { messages: res.data.messages || [], pagination: res.data.pagination || null };
        });

        return { success: true };
      } catch (error) {
        return { success: false, error: getErrorMessage(error) };
      }
    },

    // Earlier messages for the open chat, kept in order without duplicates.
    fetchOlderMessages: async (bookingId) => {
      const start = session();
      const { pagination, loadingOlder } = get();
      if (!start.token || loadingOlder || !openChat(start, bookingId) || !pagination) {
        return { success: false };
      }

      set({ loadingOlder: true });
      const page = Number(pagination.page) + 1;

      try {
        const res = await chatService.getMessages(
          bookingId, { page, limit: pagination.limit }, start.token
        );
        if (!openChat(start, bookingId)) return { success: false, stale: true };

        set(state => ({
          messages: mergeOlder(state.messages, res.data.messages),
          pagination: res.data.pagination || state.pagination,
          loadingOlder: false,
        }));

        return { success: true };
      } catch (error) {
        if (openChat(start, bookingId)) set({ loadingOlder: false });

        return { success: false, error: getErrorMessage(error) };
      }
    },

    // ADD MESSAGE (REST / SOCKET)

    addMessage: (bookingId, newMessage) => {
      if (!newMessage) return;
      set((state) => {
        if (String(state.activeBookingId) !== String(bookingId)) {
          return state;
        }

        const alreadyExists = state.messages.some(
          (message) => String(message._id) === String(newMessage._id)
        );

        if (alreadyExists) {
          return state;
        }

        return { messages: [...state.messages, newMessage] };
      });
    },

    // SEND MESSAGE
    sendMessage: async (bookingId, messageData) => {
      const start = session();
      if (!start.token) return noToken;

      set({ sendingMessage: true, chatError: null });

      try {
        const res = await chatService.sendMessage(bookingId, messageData, start.token);
        if (!openChat(start, bookingId)) return { success: false, stale: true };

        const newMessage = res.data;

        get().addMessage(bookingId, newMessage);
        set({ sendingMessage: false });

        return { success: true, data: newMessage };
      } catch (error) {
        const errorMessage = getErrorMessage(error);
        if (!openChat(start, bookingId)) return { success: false, error: errorMessage };

        // The booking changed while the chat was open (completed, started, cancelled or
        // given to another barber). Read the access again instead of hiding the history.
        if (ACCESS_CHANGED.includes(errorCode(error))) {
          set({ sendingMessage: false });
          await get().recheckChat(bookingId);
          return { success: false, error: errorMessage, accessChanged: true };
        }

        // The message stays in the input, so the error is shown next to it, not over the chat.
        set({ sendingMessage: false });

        return { success: false, error: errorMessage };
      }
    },

    // MARK MESSAGES AS READ

    markAsRead: async (bookingId) => {
      const start = session();
      if (!start.token) return noToken;

      set({ markingAsRead: true });

      try {
        const res = await chatService.markAsRead(bookingId, start.token);
        if (!same(start)) return { success: false, stale: true };

        set((state) => ({
          markingAsRead: false,
          conversations: state.conversations.map((item) => {
            const itemBookingId = item.bookingId?._id || item.bookingId;

            return String(itemBookingId) === String(bookingId)
              ? { ...item, unreadCount: 0 }
              : item;
          }),
        }));

        return { success: true, data: res.data };
      } catch (error) {
        // A missed read receipt must not replace the conversation with an error.
        if (same(start)) set({ markingAsRead: false });

        return { success: false, error: getErrorMessage(error) };
      }
    },

    updateConversationLastMessage: (bookingId, message, incrementUnread = false) => {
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
            lastMessage: message?.text || (message?.imageUrl ? 'Photo' : ''),
            lastMessageAt: message?.createdAt,
            unreadCount: (item.unreadCount || 0) + (incrementUnread ? 1 : 0),
          };
        });

        updatedConversations.sort(
          (a, b) => new Date(b.lastMessageAt || 0) - new Date(a.lastMessageAt || 0),
        );

        return { conversations: updatedConversations };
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

    clearActiveChat: (bookingId) => {
      // A newer chat may already be open; only clear the one that is closing.
      if (bookingId != null && String(get().activeBookingId) !== String(bookingId)) return;
      set({ ...emptyChat });
    },

    // Everything, on sign-out or account switch.
    resetChat: () => set({ ...emptyChat, conversations: [], owner: null, conversationsLoading: false, conversationsError: null }),

    // CLEAR CHAT ERROR

    clearChatError: () => {
      set({ chatError: null });
    },
  };
});

// A different account never sees the previous account's inbox or open chat.
useAuthStore.subscribe?.((state, previous) => {
  const now = state?.user?._id || state?.user?.id || null;
  const before = previous?.user?._id || previous?.user?.id || null;
  if (now !== before || (!state?.token && previous?.token)) useChatStore.getState().resetChat();
});

export default useChatStore;
