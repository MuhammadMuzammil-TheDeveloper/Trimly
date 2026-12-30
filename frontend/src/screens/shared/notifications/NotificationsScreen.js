import { ui } from '../../../theme/luxury';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, View, Text, FlatList, TouchableOpacity, ActivityIndicator, RefreshControl, StyleSheet, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import useNotificationStore from '../../../store/useNotificationStore';
import { accountId, closesForms, isFeedbackAlert, isLoyaltyNotice, isReviewRequest, routeOrInbox, validId } from '../../../utils/noticeRoute';
import { askToLeave } from '../../../utils/unsavedEdits';
import navigationRef from '../../../navigation/navigationRef';
import { serverNow } from '../../../utils/serverClock';
import { readAppointment, readAppointmentCode } from '../../../services/bookingReads';
import useAuthStore from '../../../store/useAuthStore';
import Colors from '../../../constants/Colors';

import { actionError, customerAction, paymentOpen, proposalOf } from '../../../services/appointmentActions';
import CancelBooking from '../../Customer/Bookings/CancelBooking';
import { statusOf } from '../../../utils/responseUtils';
import staff from '../../../services/ownerStaffService';
import useOwnerSalonStore, { activeSalonId } from '../../../store/useOwnerSalonStore';
import { toast } from '../../../utils/toast';

// Push destinations already started. A remounted inbox must not replay one.
const startedTargets = new WeakSet();

function AppointmentActions({ booking, account, navigation, refresh }) {
  const [now, setNow] = useState(serverNow());
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  const lock = useRef(false);
  const proposal = proposalOf(booking, now);
  const canPay = paymentOpen(booking, now);
  useEffect(() => {
    live.current = true;
    const timer = setInterval(() => setNow(serverNow()), 1000);
    return () => { live.current = false; clearInterval(timer); };
  }, []);
  const current = () => live.current && navigation.isFocused() &&
    accountId(useAuthStore.getState().user) === account;
  const respond = action => {
    const accept = action === 'ACCEPT';
    Alert.alert(accept ? 'Accept this new time?' : 'Reject and cancel this booking?',
      accept ? proposal.date + ' at ' + proposal.start + ' PKT. Your deposit carries over.'
        : 'Rejecting cancels the appointment and requests a full deposit refund. No response keeps the original time.', [
        { text: 'Back', style: 'cancel' },
        { text: accept ? 'Accept' : 'Reject and cancel', onPress: async () => {
          if (lock.current || !current()) return;
          lock.current = true;
          setBusy(true);
          try {
            const result = await customerAction(booking, account, action, current);
            if (current()) toast.success(accept ? 'New time accepted.' : 'Booking cancelled.');
          } catch (error) {
            if (current()) toast.error(actionError(error), 5000);
          } finally {
            if (current()) refresh();
          }
        } },
      ]);
  };

  if (canPay) return (
    <TouchableOpacity style={styles.action} onPress={() => {
      if (!current()) return;
      if (!paymentOpen(booking)) return refresh();
      navigation.navigate('Payment', { booking, account });
    }}>
      <Text style={styles.actionText}>Pay PKR {booking.depositAmount} deposit ({Math.ceil((Date.parse(booking.holdExpiresAt) - now) / 1000)}s left)</Text>
    </TouchableOpacity>
  );
  // A paid, waiting appointment can be cancelled here. The server preview says whether
  // the deposit is kept or refunded, including after the salon changed the barber.
  if (!proposal && statusOf(booking) === 'CONFIRMED') return (
    <View>
      {!!booking.substitutedAt && (
        <Text style={styles.message}>Your salon changed your barber. Review the cancellation terms to check whether your deposit qualifies for a refund.</Text>
      )}
      <CancelBooking bookingId={booking._id || booking.bookingId} account={account} onChanged={refresh} />
    </View>
  );
  if (!proposal) return <TouchableOpacity onPress={refresh} style={{ paddingVertical: 10 }}>
    <Text style={styles.link}>Refresh appointment</Text>
  </TouchableOpacity>;
  return (
    <View>
      <Text style={styles.message}>New time: {proposal.date} {proposal.start} - {proposal.end} PKT</Text>
      <Text style={styles.message}>Reason: {proposal.reason}</Text>
      <Text style={styles.message}>Respond by {new Date(proposal.expires).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })} PKT. No response keeps your original time.</Text>
      <TouchableOpacity disabled={busy} style={styles.action} onPress={() => respond('ACCEPT')}>
        <Text style={styles.actionText}>{busy ? 'Checking...' : 'Accept new time'}</Text>
      </TouchableOpacity>
      <TouchableOpacity disabled={busy} style={{ paddingVertical: 12 }} onPress={() => respond('REJECT')}>
        <Text style={{ color: Colors.error }}>Reject and cancel booking</Text>
      </TouchableOpacity>
    </View>
  );
}

const INITIAL_VISIBLE_COUNT = 5;

// Time for today's items, date for older ones
const formatWhen = (value) => {
  const date = new Date(value);
  if (date.toDateString() === new Date().toDateString()) {
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
  return date.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
};

const iconOf = (item) => {
  if (item.type === 'BOOKING_CONFIRMED') return 'checkmark-circle-outline';
  if (isLoyaltyNotice(item)) return 'gift-outline';
  if (isReviewRequest(item)) return 'star-outline';
  if (isFeedbackAlert(item)) return 'chatbubble-ellipses-outline';
  if (CANCELLED_TYPES.includes(item.type)) return 'close-circle-outline';
  if (String(item.type).startsWith('RESCHEDULE')) return 'calendar-outline';
  if (REQUEST_TYPES.includes(item.type)) return 'time-outline';
  return 'notifications-outline';
};

const CANCELLED_TYPES = ['BOOKING_CANCELLED', 'BOOKING_CANCELLED_BY_SALON', 'BOOKING_REJECTED', 'BOOKING_TIMEOUT',
  'OFF_PEAK_REJECTED', 'OFF_PEAK_CANCELLED', 'BOOKING_EXPIRED', 'BOOKING_NO_SHOW'];
const REQUEST_TYPES = ['BOOKING_REQUEST', 'OFF_PEAK_REQUEST', 'NEW_BOOKING_REQUEST', 'BOOKING_PENDING'];

// The colour says what kind of news it is before the title is read.
const toneOf = (type) => {
  if (type === 'BOOKING_CONFIRMED' || type === 'BOOKING_COMPLETED') return 'good';
  return CANCELLED_TYPES.includes(type) ? 'bad' : 'plain';
};

// The day a notice arrived, for the heading above the first one of that day group.
const dayGroup = (item) => {
  const date = new Date(item?.sentAt || item?.createdAt);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return 'Today';
  today.setDate(today.getDate() - 1);
  return date.toDateString() === today.toDateString() ? 'Yesterday' : 'Earlier';
};

const NotificationsScreen = ({ navigation, route }) => {
  const [showAll, setShowAll] = useState(false);
  const {
    notifications, unreadCount, notificationsLoading, notificationsRefreshing, loadingMore,
    notificationError, fetchNotifications, fetchUnreadCount, refreshNotifications,
    loadMoreNotifications, markAsRead, markAllAsRead,
  } = useNotificationStore();

  useEffect(() => {
    fetchNotifications(1, false);
    fetchUnreadCount();
  }, []);

  const account = useAuthStore(state => accountId(state.user));
  const [target, setTarget] = useState(null);
  const [detail, setDetail] = useState(null);
  const [booking, setBooking] = useState(null);
  const fromPush = route?.params?.appointment;
  const ownerTarget = route?.params?.ownerBooking;
  const [ownerNote, setOwnerNote] = useState(null);
  const [handledNotice, setHandledNotice] = useState(null);
  const ownerRun = useRef(null);

  const stopOwnerSearch = useCallback(() => {
    ownerRun.current = null;
    setOwnerNote(null);
  }, []);

  // A substitute notice names the booking only. Find its salon, select it, then open the list.
  // The newest notice wins; leaving the screen, Close or another account abandons the search.
  const openOwnerBooking = async target => {
    const signedIn = () => {
      const state = useAuthStore.getState();
      return Boolean(state.isAuthenticated && state.token && accountId(state.user) === target.account &&
        state.user.roles?.includes('SALON_OWNER'));
    };
    if (!target || !validId(target.bookingId) || !signedIn()) return;
    const key = JSON.stringify([target.bookingId, target.notificationId, target.sentAt]);
    if (ownerRun.current?.key === key) return;
    const run = { key };
    ownerRun.current = run;
    const live = () => ownerRun.current === run && signedIn();
    setTarget(null);
    setOwnerNote({ text: 'Finding the booking...' });
    try {
      const branchId = await staff.locateSubstitute(target.bookingId, live, target.branchId);
      if (!live() || !navigation.isFocused()) return;
      if (branchId) {
        useOwnerSalonStore.getState().select(branchId);
        if (activeSalonId(useOwnerSalonStore.getState()) !== branchId) throw new Error('Salon unavailable');
        setOwnerNote(null);
        navigation.navigate('OwnerBarberBookings', { scope: { ownerId: target.account, branchId }, focus: target.bookingId });
        if (navigation.isFocused()) throw new Error('Booking screen unavailable');
      } else {
        setOwnerNote({ text: 'This booking is no longer listed as needing a substitute.' });
      }
      setHandledNotice(target);
    } catch {
      if (live()) {
        setOwnerNote({ text: 'We could not confirm whether this booking still needs a substitute. Check your connection and try again.', retry: target });
      }
    } finally {
      if (ownerRun.current === run) {
        ownerRun.current = null;
        if (!signedIn()) setOwnerNote(null);
      }
    }
  };

  useEffect(() => navigation.addListener('blur', stopOwnerSearch), [navigation, stopOwnerSearch]);
  useEffect(() => stopOwnerSearch, [account, stopOwnerSearch]);

  useEffect(() => {
    if (!ownerTarget || startedTargets.has(ownerTarget)) return;
    startedTargets.add(ownerTarget);
    navigation.setParams({ ownerBooking: undefined });
    openOwnerBooking(ownerTarget);
  }, [ownerTarget]);

  // Only the exact notice that was opened is marked. A push can be handled before its row loads.
  useEffect(() => {
    if (!handledNotice || handledNotice.account !== account || !validId(handledNotice.notificationId)) return;
    const row = notifications.find(item => item._id === handledNotice.notificationId);
    if (!row || row.userId !== account || row.type !== handledNotice.type ||
        (row.bookingId?._id || row.bookingId) !== handledNotice.bookingId ||
        (handledNotice.sentAt && Date.parse(row.sentAt) !== Date.parse(handledNotice.sentAt))) return;
    setHandledNotice(null);
    if (!row.isRead) markAsRead(row._id);
  }, [handledNotice, account, notifications, markAsRead]);

  useEffect(() => {
    if (!fromPush) return;
    navigation.setParams({ appointment: undefined });
    if (fromPush.account === account && validId(fromPush.bookingId)) {
      setDetail(null);
      setTarget(fromPush);
    }
  }, [account, fromPush, navigation]);

  useEffect(() => {
    setDetail(null);
    setBooking(null);
    if (!target || target.account !== account) return;
    let active = true;
    const current = () => {
      const state = useAuthStore.getState();
      return active && state.isAuthenticated && accountId(state.user) === account &&
        state.user?.roles?.includes('CUSTOMER');
    };
    const open = async () => {
      if (!current()) return;
      const row = await readAppointment(useAuthStore.getState().token, target.bookingId);
      if (!current()) return;
      if ((row._id || row.bookingId) !== target.bookingId) throw new Error('Unexpected appointment');
      const status = row.statusId?.name || row.status?.name || row.status;
      if (typeof status !== 'string') throw new Error('Missing status');
      let code;
      if (status === 'CONFIRMED') {
        code = row.appointmentCode;
        if (!code) {
          try {
            const reply = await readAppointmentCode(useAuthStore.getState().token, target.bookingId);
            if (reply.bookingId === target.bookingId && reply.status === 'CONFIRMED') {
              code = reply.appointmentCode;
            }
          } catch (error) {
            if ([401, 403].includes(error.response?.status)) throw error;
          }
        }
      }
      if (!current()) return;
      const lines = [row.branchName, row.barberName || row.barberId?.name,
        String(row.bookingDate || '').slice(0, 10), row.startTime, status.replace(/_/g, ' ')];
      if (code && ['string', 'number'].includes(typeof code)) lines.push('Appointment code ' + code);
      setBooking({ row, target });
      setDetail(lines.filter(value => typeof value === 'string' && value).join(' | '));
    };
    open().catch(() => {
      if (current()) setDetail('Appointment unavailable. Check My Bookings for the latest status.');
    });
    const unsubscribe = navigation.addListener('blur', () => {
      active = false;
      setTarget(null);
      setDetail(null);
    });
    return () => { active = false; unsubscribe(); };
  }, [target, account, navigation]);

  // On cold start either the appointment or the inbox may finish first.
  useEffect(() => {
    if (!target || target.account !== account || booking?.target !== target ||
        !validId(target.notificationId) || !navigation.isFocused()) return;
    const row = notifications.find(item => item._id === target.notificationId);
    if (row && !row.isRead && row.userId === account && (row.bookingId?._id || row.bookingId) === target.bookingId &&
        (row.sentAt === target.sentAt || Date.parse(row.sentAt) === Date.parse(target.sentAt))) {
      markAsRead(target.notificationId);
    }
  }, [target, booking, account, notifications, markAsRead, navigation]);

  const openItem = item => {
    const { user } = useAuthStore.getState();
    const destination = routeOrInbox(item, user?.roles, accountId(user));
    if (!destination) return;
    const [root, params] = destination;
    if (params.params?.ownerBooking) {
      openOwnerBooking(params.params.ownerBooking);
      return;
    }
    stopOwnerSearch();
    const opening = closesForms(destination);
    if (opening) {
      // The screen that opens marks the notice itself. This inbox may be on another role's side.
      askToLeave(() => {
        // The session may have changed while a question was open.
        const now = useAuthStore.getState().user;
        const route = routeOrInbox(item, now?.roles, accountId(now));
        if (closesForms(route) === opening) navigationRef.navigate(...route);
      }, opening);
      return;
    }
    if (params.params?.appointment) {
      setDetail(null);
      setTarget(params.params.appointment);
      return;
    }
    if (root === 'Barber' && params.screen === 'BookingRequestDetails') {
      // An owner-barber may be reading this on the owner side, where the barber screens are not.
      if (user?.roles?.includes('SALON_OWNER')) navigationRef.navigate(root, params);
      else navigation.navigate('BookingRequestDetails', params.params);
      return;
    }
    // A loyalty notice, review request or feedback alert that could not be verified stays unread.
    if (!item.isRead && !isLoyaltyNotice(item) && !isReviewRequest(item) && !isFeedbackAlert(item)) markAsRead(item._id);
  };

  const renderRow = (item) => {
    const tone = toneOf(item.type);
    return (
      <TouchableOpacity
        style={[styles.row, !item.isRead && styles.unreadRow]}
        activeOpacity={0.8}
        onPress={() => openItem(item)}
      >
        <View style={[styles.icon, tone === 'good' && styles.iconGood, tone === 'bad' && styles.iconBad]}>
          <Ionicons
            name={iconOf(item)}
            size={20}
            color={tone === 'good' ? ui.c.onSuccess : tone === 'bad' ? ui.c.onError : Colors.accent}
          />
        </View>

        <View style={styles.flex}>
          <View style={styles.titleRow}>
            <Text style={[styles.title, !item.isRead && styles.unreadTitle]}>{item.title}</Text>
            <Text style={styles.when}>{formatWhen(item.sentAt || item.createdAt)}</Text>
          </View>
          <View style={styles.titleRow}>
            <Text style={[styles.message, styles.flex]}>{item.message}</Text>
            {!item.isRead && <View style={styles.dot} accessible accessibilityLabel="Unread" />}
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  const renderNotification = ({ item, index }) => {
    const group = index === undefined ? null : dayGroup(item);
    if (!group || (index > 0 && dayGroup(notifications[index - 1]) === group)) return renderRow(item);
    return (
      <View>
        <Text style={styles.group} accessibilityRole="header">{group}</Text>
        {renderRow(item)}
      </View>
    );
  };

  const renderFooter = () => (
    <View>
      {loadingMore && <ActivityIndicator color={Colors.secondary} style={styles.footerLoader} />}
      {notifications.length > INITIAL_VISIBLE_COUNT && (
        <TouchableOpacity style={styles.more} onPress={() => setShowAll((prev) => !prev)}>
          <Text style={styles.link}>{showAll ? 'See less' : 'See more'}</Text>
          <Ionicons name={showAll ? 'chevron-up' : 'chevron-down'} size={16} color={Colors.textGold} />
        </TouchableOpacity>
      )}
    </View>
  );

  const renderBody = () => {
    if (notificationsLoading && notifications.length === 0) {
      return <ActivityIndicator size="large" color={Colors.secondary} style={styles.flex} />;
    }

    if (notificationError && notifications.length === 0) {
      return (
        <View style={styles.center}>
          <Text style={styles.error}>{notificationError}</Text>
          <TouchableOpacity onPress={() => fetchNotifications(1, false)}>
            <Text style={styles.link}>Try again</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <FlatList
        data={showAll ? notifications : notifications.slice(0, INITIAL_VISIBLE_COUNT)}
        keyExtractor={(item) => item._id}
        renderItem={renderNotification}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={notificationsRefreshing}
            onRefresh={refreshNotifications}
            tintColor={Colors.secondary}
            colors={[Colors.secondary]}
          />
        }
        onEndReached={showAll ? loadMoreNotifications : undefined}
        onEndReachedThreshold={0.4}
        ListEmptyComponent={
          <View style={styles.center}>
            <Ionicons name="notifications-off-outline" size={40} color={Colors.textMuted} />
            <Text style={styles.emptyTitle}>No notifications yet</Text>
          </View>
        }
        ListFooterComponent={renderFooter}
      />
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={Colors.primary} />

      <View style={styles.header}>
        <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()} hitSlop={10}>
          <Ionicons name="arrow-back" size={23} color={Colors.white} />
        </TouchableOpacity>
        <View style={styles.flex}>
          <Text style={styles.headerTitle}>Notifications</Text>
          {unreadCount > 0 && <Text style={styles.headerNote}>{unreadCount} unread</Text>}
        </View>
        {unreadCount > 0 && (
          <TouchableOpacity onPress={() => markAllAsRead()} hitSlop={10}>
            <Text style={styles.readAll}>Read all</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.body}>
        {!!ownerNote && (
          <View style={[styles.card, styles.unreadCard]}>
            <View style={styles.flex}>
              <Text style={styles.message}>{ownerNote.text}</Text>
              {!!ownerNote.retry && (
                <TouchableOpacity onPress={() => openOwnerBooking(ownerNote.retry)} style={{ paddingVertical: 10 }}>
                  <Text style={styles.link}>Try again</Text>
                </TouchableOpacity>
              )}
            </View>
            <TouchableOpacity onPress={stopOwnerSearch} hitSlop={10}>
              <Text style={styles.link}>Close</Text>
            </TouchableOpacity>
          </View>
        )}
        {target && target.account === account && (
          <View style={[styles.card, styles.unreadCard]}>
            <View style={{ flex: 1, maxHeight: 300 }}>
              <ScrollView style={{ maxHeight: 300 }} nestedScrollEnabled>
                <Text style={styles.unreadTitle}>Appointment</Text>
                <Text style={styles.message}>{detail || 'Checking appointment...'}</Text>
                {booking?.target === target && (
                  <AppointmentActions booking={booking.row} account={account} navigation={navigation}
                    refresh={() => setTarget({ ...target })} />
                )}
              </ScrollView>
            </View>
            <TouchableOpacity onPress={() => setTarget(null)} hitSlop={10}>
              <Text style={styles.link}>Close</Text>
            </TouchableOpacity>
          </View>
        )}
        {renderBody()}
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: Colors.primary },
  body: { flex: 1, ...ui.canvas },
  flex: { flex: 1 },

  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, ...ui.hero },
  back: { marginRight: 8, ...ui.iconButton },
  headerTitle: { fontSize: 18, fontWeight: '700', color: ui.c.onChrome },
  headerNote: { fontSize: 12, color: ui.c.onChromeMuted },
  readAll: { color: Colors.accent, fontSize: 13, fontWeight: '700' },

  list: { flexGrow: 1, paddingBottom: 24 },
  group: { fontSize: 13, fontWeight: '800', color: Colors.textSecondary, paddingHorizontal: 16, paddingTop: 16,
    paddingBottom: 2 },
  // Each notice is its own card; an unread one carries a gold edge as well as the tint.
  row: { flexDirection: 'row', gap: 12, marginHorizontal: 12, marginTop: 8, padding: 14, borderRadius: 16,
    backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.goldLine },
  unreadRow: { backgroundColor: Colors.goldTint, borderLeftWidth: 4, borderLeftColor: ui.c.goldOnCard },
  icon: { width: 40, height: 40, borderRadius: 20, backgroundColor: Colors.hero, alignItems: 'center',
    justifyContent: 'center' },
  iconGood: { backgroundColor: ui.c.success },
  iconBad: { backgroundColor: ui.c.error },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: ui.c.goldOnCard, alignSelf: 'center' },

  action: { padding: 12, marginTop: 8, ...ui.action },
  actionText: ui.actionText,
  // The appointment and salon-search panels that open above the list.
  card: { flexDirection: 'row', borderWidth: 1, borderColor: Colors.border, padding: 14, marginHorizontal: 12,
    marginTop: 12, ...ui.card },
  unreadCard: ui.ticket,
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  title: { flex: 1, color: Colors.text, fontSize: 14, fontWeight: '600' },
  unreadTitle: { fontWeight: '800' },
  when: { fontSize: 11, color: Colors.textSecondary },
  message: { fontSize: 13, lineHeight: 18, marginTop: 3, color: ui.c.onCardMuted },

  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14 },
  link: { fontSize: 13, fontWeight: '700', color: ui.c.goldOnCard },
  footerLoader: { paddingVertical: 15 },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  emptyTitle: { color: Colors.text, fontSize: 16, fontWeight: '700', marginTop: 12 },
  error: { color: '#B33A3A', fontSize: 13, textAlign: 'center', marginBottom: 12 },
});

export default NotificationsScreen;