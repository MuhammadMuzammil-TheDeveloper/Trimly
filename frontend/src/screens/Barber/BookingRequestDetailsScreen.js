import React, { useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  Image,
  ScrollView,
  StatusBar,
  ActivityIndicator,
  Pressable,
  TextInput,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';

import useNotificationStore from '../../store/useNotificationStore';
import { actionError, barberDetail, requestDeadline } from '../../services/appointmentActions';
import useBarberAction from '../../hooks/useBarberAction';
import formatDuration from '../../utils/formatDuration';
import { serverNow } from '../../utils/serverClock';
import { respondByText } from '../../utils/respondBy';
import { t } from '../../utils/barberText';
import { toast } from '../../utils/toast';
import { initialsOf } from '../../utils/salonMap';
import { useThemedStyles } from '../../theme/useTheme';
import { InfoRow, RowGroup } from '../../components/Barber/ProfileSection';
import Colors from '../../constants/Colors';

// What a booking that is no longer waiting for an answer means for the barber.
const OVER = {
  CONFIRMED: 'This appointment is confirmed.',
  IN_PROGRESS: 'This service is in progress.',
  COMPLETED: 'This service is completed.',
  CANCELLED: 'This booking was cancelled.',
  REJECTED: 'This request was rejected.',
  EXPIRED: 'This request expired.',
  NO_SHOW: 'The customer did not arrive.',
  PENDING_CUSTOMER: 'Waiting for the customer to pay the deposit.',
  PENDING_CUSTOMER_RESCHEDULE: 'Waiting for the customer to answer your new time.',
};

const BookingRequestDetailsScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();

  const { bookingId, notificationId, sentAt, account } = route.params || {};
  const [bookingRequestDetails, setDetails] = useState(null);
  const [bookingRequestError, setError] = useState('');
  const [bookingRequestLoading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  const { run, working: actionLoading, current, owner } = useBarberAction(bookingId);
  const [reason, setReason] = useState('');
  const [declining, setDeclining] = useState(false);
  const styles = useThemedStyles(makeStyles);
  const [currentTime, setCurrentTime] = useState(serverNow());

  // Prevent expiration alert from appearing multiple times
  const expiryAlertShown = useRef(false);

  // A late response for an earlier tap must not replace the currently visible booking.
  useEffect(() => {
    let active = true;
    expiryAlertShown.current = false;
    setDetails(null);
    setLoading(true);
    setError('');
    if (account && account !== owner) {
      setError('Sign in to the correct account to view this request.');
      setLoading(false);
      return;
    }
    barberDetail(bookingId, owner).then(row => {
      if (!active) return;
      setDetails(row);
      // A push may open this screen before the inbox has loaded.
      if (notificationId && sentAt && navigation.isFocused()) {
        const inbox = useNotificationStore.getState();
        const cached = inbox.notifications.find(item => item._id === notificationId);
        if (!cached || (cached.bookingId === bookingId && Date.parse(cached.sentAt) === Date.parse(sentAt))) {
          inbox.markAsRead(notificationId);
        }
      }
    }).catch(error => { if (active) setError(actionError(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [bookingId, owner, reload, account, notificationId, sentAt, navigation]);

  useEffect(() => { setReason(''); setDeclining(false); }, [bookingId]);

  // Update countdown every second
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(serverNow());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  const booking = bookingRequestDetails?.bookingId === bookingId &&
    bookingRequestDetails?.barberId === owner ? bookingRequestDetails : null;

  // Countdown calculation
  const expiryTime = requestDeadline(booking);
  const offPeak = booking?.status === 'PENDING_BARBER_APPROVAL';
  const isPending = offPeak || booking?.status === 'PENDING_BARBER';

  const hasValidExpiry =
    expiryTime !== null && Number.isFinite(expiryTime);

  const remainingMs = hasValidExpiry
    ? Math.max(0, expiryTime - currentTime)
    : null;

  const isExpired = isPending && hasValidExpiry && remainingMs === 0;

  const formatCountdown = (milliseconds) => {
    if (milliseconds === null) return 'Unavailable';

    const totalSeconds = Math.floor(milliseconds / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;

    return `${String(minutes).padStart(2, '0')}:${String(
      seconds
    ).padStart(2, '0')}`;
  };

  // Automatically close screen when request expires
  useEffect(() => {
    if (actionLoading || !booking || !isExpired || expiryAlertShown.current) {
      return;
    }

    expiryAlertShown.current = true;

    Alert.alert(
      'Request Expired',
      'The response deadline for this booking has passed.',
      [
        {
          text: 'OK',
          onPress: () => {
            if (navigation.isFocused()) navigation.goBack();
          },
        },
      ],
      { cancelable: false }
    );
  }, [
    booking,
    actionLoading,
    isExpired,
    navigation,
  ]);

  const formatDate = (date) => {
    if (!date) return 'N/A';

    const parsedDate = new Date(`${date}T00:00:00`);

    if (Number.isNaN(parsedDate.getTime())) return date;

    return parsedDate.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
  };

  const formatTime = (time) => {
    if (!time) return 'N/A';

    const [hours, minutes] = time.split(':');
    const date = new Date();

    date.setHours(Number(hours), Number(minutes));

    return date.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  const canAnswer = !actionLoading && hasValidExpiry && !isExpired;
  const decide = action => {
    if (!canAnswer || !current()) return;
    const reject = action === 'REJECT';
    if (reject && reason.trim().length < 3) {
      toast.warning('Please write a short reason for the customer.');
      return;
    }
    const prompt = offPeak ? 'The deposit has already been taken.'
      : 'The customer will be asked to pay the deposit.';
    Alert.alert(reject ? 'Reject booking?' : 'Accept booking?', reject ? reason.trim() : prompt, [
      { text: 'Back', style: 'cancel' },
      { text: reject ? 'Reject' : 'Accept', onPress: () =>
        run(action, { status: booking.status, reason }, result => {
          toast.success(reject ? 'Booking declined.' : 'Booking accepted successfully!');
          navigation.goBack();
        }) },
    ]);
  };

  const dim = ({ pressed }) => pressed && styles.pressed;
  const button = (label, onPress, extra) => (
    <Pressable style={state => [styles.button, extra, dim(state)]} onPress={onPress} accessibilityRole="button">
      <Text style={extra ? styles.outlineText : styles.solidText}>{t(label)}</Text>
    </Pressable>
  );

  // Loading state
  if (bookingRequestLoading && !booking) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={styles.accent.color} />
        <Text style={styles.muted}>{t('Loading booking details...')}</Text>
      </View>
    );
  }

  // Error state
  if (bookingRequestError && !booking) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{bookingRequestError}</Text>
        {button('Try Again', () => setReload(value => value + 1))}
        {button('Back', () => navigation.goBack(), styles.outline)}
      </View>
    );
  }

  if (!booking) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{t('Booking details not available.')}</Text>
      </View>
    );
  }

  const customerName = booking.customer?.name || 'N/A';
  // The same screen shows a request to answer and, later, what became of it.
  const paid = offPeak || ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(booking.status);
  const good = !isPending && ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(booking.status);
  const services = booking.services || [];
  const rejectOff = !canAnswer;

  return (
    <SafeAreaView style={styles.page} edges={['bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={styles.hero.backgroundColor} />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled">
        {/* Who is asking, and how long there is to answer. */}
        <SafeAreaView edges={['top']} style={styles.hero}>
          <View style={styles.bar}>
            <Pressable style={styles.back} onPress={() => navigation.goBack()} accessibilityRole="button"
              accessibilityLabel={t('Back')}>
              <Ionicons name="arrow-back" size={22} color={styles.barTitle.color} />
            </Pressable>
            <Text style={styles.barTitle} accessibilityRole="header">{t(isPending ? 'Booking Request' : 'Booking Details')}</Text>
            <View style={styles.back} />
          </View>

          {booking.customer?.profilePhoto ? (
            <Image source={{ uri: booking.customer.profilePhoto }} style={styles.photo} />
          ) : (
            <View style={[styles.photo, styles.photoEmpty]}>
              <Text style={styles.initials}>{initialsOf(customerName)}</Text>
            </View>
          )}
          <Text style={styles.name} numberOfLines={2}>{customerName}</Text>
          <Text style={styles.phone} selectable>{booking.customer?.phone || 'N/A'}</Text>

          <View style={[styles.deadline, isExpired && styles.deadlineOver, good && styles.deadlineGood]}>
            {isPending ? (
              <>
                <Ionicons name="time-outline" size={15}
                  color={isExpired ? styles.deadlineOverText.color : styles.deadlineText.color} />
                {/* Off-peak: a fixed time, not a countdown that could read hundreds of minutes. */}
                <Text style={[styles.deadlineText, isExpired && styles.deadlineOverText]}>
                  {isExpired ? t('Request Expired') : offPeak ? t('Respond before') : t('Time Remaining')}{' '}
                  {offPeak && hasValidExpiry ? respondByText(expiryTime, currentTime) : formatCountdown(remainingMs)}
                </Text>
              </>
            ) : (
              <Text style={[styles.deadlineText, good && styles.deadlineGoodText]}>
                {t(OVER[booking.status] || 'This booking request is no longer pending.')}
              </Text>
            )}
          </View>
        </SafeAreaView>

        <View style={styles.body}>
          <RowGroup title={t('Appointment')}>
            <InfoRow icon="calendar-outline" label={t('Date')} value={formatDate(booking.date)} />
            <InfoRow icon="time-outline" label={t('Time')}
              value={`${formatTime(booking.startTime)} to ${formatTime(booking.endTime)}`}
              detail={formatDuration(booking.totalDuration)} />
            {!!booking.branch?.name && (
              <InfoRow icon="storefront-outline" label={t('Salon')} value={booking.branch.name}
                detail={booking.branch.address} />
            )}
          </RowGroup>

          <View>
            <Text style={styles.heading} accessibilityRole="header">{t('Services')}</Text>
            <View style={styles.sheet}>
              {services.length > 0 ? services.map((service, index) => (
                <View key={service.serviceId || index} style={styles.line}>
                  <View style={styles.grow}>
                    <Text style={styles.item}>{service.name}</Text>
                    <Text style={styles.muted}>{formatDuration(service.durationMinutes)}</Text>
                  </View>
                  <Text style={styles.item}>Rs. {service.price}</Text>
                </View>
              )) : <Text style={[styles.muted, styles.line]}>{t('No services found.')}</Text>}
              <View style={[styles.line, styles.total]}>
                <Text style={[styles.totalText, styles.grow]}>{t('Total Amount')}</Text>
                <Text style={styles.totalText}>Rs. {booking.totalAmount ?? 0}</Text>
              </View>
              {/* Taken already for an off-peak request and for a confirmed booking. */}
              <View style={styles.depositLine}>
                <Text style={[styles.muted, styles.grow]}>{t(paid ? 'Deposit paid' : 'Required Deposit')}</Text>
                <Text style={styles.muted}>Rs. {booking.depositAmount ?? 0}</Text>
              </View>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* The answer stays in reach. Rejecting asks for its reason only once chosen. */}
      {isPending && (
        <View style={styles.footer}>
          {declining && (
            <TextInput style={styles.reason} value={reason} onChangeText={setReason} maxLength={500} multiline
              autoFocus editable={!actionLoading} placeholder={t('Reason if rejecting (shown to customer)')}
              placeholderTextColor={styles.muted.color} accessibilityLabel="Rejection reason" />
          )}
          <View style={styles.answers}>
            <Pressable accessibilityRole="button" disabled={rejectOff}
              style={state => [styles.button, styles.outline, styles.answer, rejectOff && styles.off, dim(state)]}
              onPress={() => (declining ? decide('REJECT') : setDeclining(true))}>
              <Text style={styles.rejectText}>{t(declining ? 'Confirm reject' : 'Reject')}</Text>
            </Pressable>
            {declining ? (
              <Pressable accessibilityRole="button" style={state => [styles.button, styles.outline, styles.answer, dim(state)]}
                onPress={() => setDeclining(false)}>
                <Text style={styles.outlineText}>{t('Keep request')}</Text>
              </Pressable>
            ) : (
              <Pressable accessibilityRole="button" disabled={!canAnswer}
                style={state => [styles.button, styles.answer, !canAnswer && styles.off, dim(state)]}
                onPress={() => decide('ACCEPT')}>
                {actionLoading ? <ActivityIndicator color={styles.solidText.color} />
                  : <Text style={styles.solidText}>{t('Accept')}</Text>}
              </Pressable>
            )}
          </View>
        </View>
      )}
    </SafeAreaView>
  );
};

function makeStyles({ colors: c, typography: t, spacing: p, radius: r, minTouchSize, luxury: l }) {
  const label = { ...t.label, fontSize: 14 };
  return {
    page: { flex: 1, backgroundColor: l.canvas },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: p.xl, gap: p.md, backgroundColor: l.canvas },
    scroll: { paddingBottom: p.xl },
    hero: { backgroundColor: Colors.hero, alignItems: 'center', paddingHorizontal: p.lg, paddingBottom: p.xl,
      borderBottomLeftRadius: 30, borderBottomRightRadius: 30 },
    bar: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', minHeight: 56, marginBottom: p.sm },
    back: { width: minTouchSize, height: minTouchSize, marginHorizontal: -p.sm, alignItems: 'center',
      justifyContent: 'center' },
    barTitle: { ...t.label, flex: 1, textAlign: 'center', color: c.onChrome },
    photo: { width: 84, height: 84, borderRadius: 42, borderWidth: 2, borderColor: l.gold },
    photoEmpty: { alignItems: 'center', justifyContent: 'center' },
    initials: { ...t.heading, color: c.onChrome },
    name: { ...t.heading, fontSize: 21, color: c.onChrome, textAlign: 'center', marginTop: p.md },
    phone: { ...t.caption, fontSize: 14, color: c.onChromeMuted, marginTop: 2 },
    deadline: { flexDirection: 'row', alignItems: 'center', gap: p.sm, marginTop: p.md, paddingHorizontal: p.lg,
      paddingVertical: p.sm, borderRadius: r.pill, backgroundColor: c.warning },
    deadlineText: { ...t.caption, flexShrink: 1, fontWeight: '800', color: c.onWarning, textAlign: 'center',
      fontVariant: ['tabular-nums'] },
    deadlineOver: { backgroundColor: c.error },
    deadlineGood: { backgroundColor: c.success },
    deadlineGoodText: { color: c.onSuccess },
    deadlineOverText: { color: c.onError },

    body: { padding: p.lg, paddingTop: p.xl, gap: p.lg },
    heading: { ...label, fontSize: 15, fontWeight: '800', color: c.onCard, marginBottom: p.sm },
    grow: { flex: 1 },
    muted: { ...t.caption, color: c.onCardMuted },
    sheet: { ...l.panel, backgroundColor: l.paper, borderRadius: r.card, paddingHorizontal: p.lg, paddingBottom: p.md },
    line: { flexDirection: 'row', alignItems: 'center', gap: p.md, paddingVertical: p.md },
    item: { ...label, fontWeight: '700', color: c.onCard },
    total: { borderTopWidth: 1, borderColor: c.cardDivider, paddingBottom: p.xs },
    totalText: { ...label, fontSize: 17, fontWeight: '800', color: c.onCard },
    depositLine: { flexDirection: 'row', gap: p.md },

    footer: { paddingHorizontal: p.lg, paddingTop: p.md, paddingBottom: p.sm, gap: p.md,
      borderTopWidth: 1, borderColor: c.cardDivider, backgroundColor: l.paper },
    reason: { ...t.body, fontSize: 14, minHeight: 72, padding: p.md, textAlignVertical: 'top', color: c.onCard,
      borderRadius: r.md, borderWidth: 1, borderColor: c.cardDivider },
    answers: { flexDirection: 'row', gap: p.md },
    answer: { flex: 1 },
    button: { minHeight: minTouchSize, alignItems: 'center', justifyContent: 'center', paddingHorizontal: p.xl,
      borderRadius: r.pill, backgroundColor: c.action },
    solidText: { ...label, color: c.onAction },
    outline: { backgroundColor: 'transparent', borderWidth: 1, borderColor: c.cardDivider },
    outlineText: { ...label, color: c.onCard },
    rejectText: { ...label, fontWeight: '800', color: c.onError },
    errorText: { ...t.caption, color: c.onError, textAlign: 'center' },
    accent: { color: c.goldOnCard },
    off: { opacity: 0.45 },
    pressed: { opacity: 0.7 },
  };
}

export default BookingRequestDetailsScreen;
