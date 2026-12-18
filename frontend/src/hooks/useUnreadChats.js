import { useEffect } from 'react';
import { getFocusedRouteNameFromRoute } from '@react-navigation/native';

import { getBarberSocket } from '../services/barberSocket';
import useChatStore from '../store/useChatStore';
import Colors from '../constants/Colors';

// Total unread messages, kept up to date while the tabs are mounted
export default function useUnreadChats() {
  const unread = useChatStore((state) =>
    (state.conversations || []).reduce(
      (sum, c) => (c.canRead === false ? sum : sum + (c.unreadCount || 0)),
      0
    )
  );

  useEffect(() => {
    useChatStore.getState().fetchMyConversations();

    let socket;
    let timer;

    const onMessage = ({ bookingId, message }) => {
      const { activeBookingId, updateConversationLastMessage, fetchMyConversations } = useChatStore.getState();
      const isOpen = String(activeBookingId) === String(bookingId);

      if (!updateConversationLastMessage(bookingId, message, !isOpen)) {
        fetchMyConversations();
      }
    };

    // A booking was completed: refresh so chats move to the Completed tab
    const onStatusUpdated = (payload) => {
      const { applyChatStatusUpdate, fetchMyConversations } = useChatStore.getState();
      applyChatStatusUpdate(payload);
      fetchMyConversations();
    };

    const attach = () => {
      socket = getBarberSocket();
      socket?.on('new_message_notification', onMessage);
      socket?.on('booking_chat_status_updated', onStatusUpdated);
      return Boolean(socket);
    };

    // The socket may not be ready yet, so keep trying until it is
    if (!attach()) {
      timer = setInterval(() => attach() && clearInterval(timer), 1000);
    }

    return () => {
      clearInterval(timer);
      socket?.off('new_message_notification', onMessage);
      socket?.off('booking_chat_status_updated', onStatusUpdated);
    };
  }, []);

  return unread;
}

// Options for the Inbox tab: badge, and no tab bar inside an open chat
export const inboxOptions = (unread) => ({ route }) => ({
  tabBarBadge: unread > 0 ? (unread > 99 ? '99+' : unread) : undefined,
  tabBarBadgeStyle: { backgroundColor: Colors.accent, color: Colors.primary, fontSize: 10, fontWeight: '700' },
  ...(getFocusedRouteNameFromRoute(route) === 'ChatScreen' && { tabBarStyle: { display: 'none' } }),
});