import { useEffect } from 'react';
import { getFocusedRouteNameFromRoute } from '@react-navigation/native';

import { getBarberSocket } from '../services/barberSocket';
import useChatStore from '../store/useChatStore';
import { changesChat, chatTab } from '../utils/chatRules';
import Colors from '../constants/Colors';

// Total unread messages, kept up to date while the tabs are mounted
export default function useUnreadChats() {
  const unread = useChatStore((state) =>
    (state.conversations || []).reduce(
      (sum, c) => (chatTab(c) ? sum + (c.unreadCount || 0) : sum),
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

    // Substitutions, cancellations, starts and no-shows send no chat event. Read the inbox
    // again, and the open chat's access too, so a barber who lost the booking is locked out
    // and the customer sees the new barber.
    let pending;
    // Every booking changed during the wait. ANY stands for an event that names no booking.
    const ANY = '';
    const affected = new Set();
    const onBookingChange = bookingId => {
      affected.add(bookingId ? String(bookingId) : ANY);
      clearTimeout(pending);
      pending = setTimeout(() => {
        const recheck = id => affected.has(ANY) || affected.has(String(id));
        const { activeBookingId, fetchMyConversations, recheckChat } = useChatStore.getState();
        fetchMyConversations();
        if (activeBookingId && recheck(activeBookingId)) recheckChat(activeBookingId);
        affected.clear();
      }, 300);
    };
    const onNotice = response => {
      const notice = response?.data;
      if (response?.success === true && changesChat(notice?.type)) {
        onBookingChange(notice.bookingId?._id || notice.bookingId || notice.data?.bookingId);
      }
    };
    const onStatus = payload => onBookingChange(payload?.bookingId);
    // A booking was completed: its chat moves to the Completed tab and becomes read-only.
    const onStatusUpdated = payload => {
      useChatStore.getState().applyChatStatusUpdate(payload);
      onBookingChange(payload?.bookingId);
    };
    // Events sent while the connection was down are lost, so read everything again.
    const onConnect = () => onBookingChange();

    const attach = () => {
      socket = getBarberSocket();
      socket?.on('new_message_notification', onMessage);
      socket?.on('booking_chat_status_updated', onStatusUpdated);
      socket?.on('new_notification', onNotice);
      socket?.on('booking:status-changed', onStatus);
      socket?.on('connect', onConnect);
      return Boolean(socket);
    };

    // The socket may not be ready yet, so keep trying until it is
    if (!attach()) {
      timer = setInterval(() => attach() && clearInterval(timer), 1000);
    }

    return () => {
      clearInterval(timer);
      clearTimeout(pending);
      socket?.off('new_message_notification', onMessage);
      socket?.off('booking_chat_status_updated', onStatusUpdated);
      socket?.off('new_notification', onNotice);
      socket?.off('booking:status-changed', onStatus);
      socket?.off('connect', onConnect);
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