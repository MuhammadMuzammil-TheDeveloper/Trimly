import { bk, press } from '../../../constants/bookingTheme';
import BookingHeader from '../../../components/Customer/booking/BookingHeader';
import StatusSteps from '../../../components/Customer/booking/StatusSteps';
import SummaryRow from '../../../components/Customer/booking/SummaryRow';
import { bookingCard } from '../../../utils/bookingCard';
import formatDuration from '../../../utils/formatDuration';
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Pressable, ActivityIndicator, Alert, KeyboardAvoidingView, StatusBar } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';

import { rupees as money } from '../../../utils/formatMoney';
import useAuthStore from '../../../store/useAuthStore';
import { customerAction, paymentOpen, actionError } from '../../../services/appointmentActions';
import { accountId } from '../../../utils/noticeRoute';
import { serverNow } from '../../../utils/serverClock';

import usePaymentForm from '../../../hooks/usePaymentForm';
import PaymentFields from '../../../components/Customer/PaymentFields';
import { toast } from '../../../utils/toast';


const Row = ({ label, value, bold }) => (
  <View style={styles.row}>
    <Text style={styles.muted}>{label}</Text>
    <Text style={[styles.value, bold && styles.valueBold]}>{value}</Text>
  </View>
);

const formatDate = (date) => {
  const parsed = new Date(`${String(date || '').slice(0, 10)}T00:00:00`);
  return Number.isNaN(parsed.getTime())
    ? 'Date unavailable'
    : parsed.toLocaleDateString('en-PK', { day: 'numeric', month: 'short', year: 'numeric' });
};

const formatTime = (time) => {
  const [h, m] = String(time || '').split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return '';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};

const PaymentScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();
  const insets = useSafeAreaInsets();
  const token = useAuthStore((state) => state.token);

  const owner = useRef(route.params?.account || accountId(useAuthStore.getState().user)).current;
  const locked = useRef(false);
  const [uncertain, setUncertain] = useState(false);
  const booking = route.params?.booking;
  const bookingId = booking?._id || booking?.bookingId;
  const holdExpiresAt = booking?.holdExpiresAt;

  const form = usePaymentForm();
  const [paying, setPaying] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(null);

  const totalAmount = Number(booking?.totalAmount || 0);
  const depositAmount = Number(booking?.depositAmount || 0);
  const services = booking?.services || [];
  const { salon, barberName } = bookingCard(booking || {});
  const minutes = services.reduce((sum, service) => sum + (Number(service.durationMinutes) || 0), 0);

  useEffect(() => {
    if (!holdExpiresAt) {
      setRemainingSeconds(null);
      return;
    }
    const update = () =>
      setRemainingSeconds(Math.max(0, Math.ceil((new Date(holdExpiresAt).getTime() - serverNow()) / 1000)));
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [holdExpiresAt]);

  const paymentExpired = !paymentOpen(booking) || (remainingSeconds !== null && remainingSeconds <= 0);
  const countdown =
    remainingSeconds === null
      ? '--:--'
      : `${String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:${String(remainingSeconds % 60).padStart(2, '0')}`;

  const handlePayment = async () => {
    if (!bookingId || !token) {
      toast.error('Something went wrong. Please open the booking again.');
      return;
    }

    const current = () => navigation.isFocused() && accountId(useAuthStore.getState().user) === owner;
    if (locked.current || !current()) return;
    if (!paymentOpen(booking)) {
      toast.warning('This payment is no longer open. Check My Bookings.');
      return;
    }
    if (!form.validate()) return;
    locked.current = true;
    setPaying(true);
    form.clear();
    try {
      const result = await customerAction(booking, owner, 'PAY', current);
      toast.success('Payment completed successfully!');
      if (current()) navigation.replace('BookingConfirmation', {
        bookingId, appointmentCode: result.appointmentCode, booking,
      });
    } catch (error) {
      if (current()) {
        setUncertain(true);
        Alert.alert('Check payment status', actionError(error) + ' Check My Bookings before paying again.', [
          { text: 'My Bookings', onPress: () => {
            if (current()) navigation.navigate('Customer', { screen: 'CustomerTabs', params: { screen: 'Bookings' } });
          } },
        ]);
      }
    } finally {
      setPaying(false);
    }
  };

  if (!bookingId) {
    return (
      <SafeAreaView style={styles.center}>
        <Text style={styles.title}>Booking unavailable</Text>
        <Text style={styles.body}>Please return and select your booking again.</Text>
        <Pressable accessibilityRole="button" style={press(styles.payButton)} onPress={() => navigation.goBack()}>
          <Text style={styles.payText}>Go back</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  const off = paying || uncertain || paymentExpired;

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="dark-content" backgroundColor={bk.c.background} />
      <BookingHeader title="Pay the deposit" onBack={() => navigation.goBack()} />

      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={[styles.due, paymentExpired && styles.dueExpired]}>
            <Text style={styles.muted}>Deposit due now</Text>
            <Text style={styles.amount}>{money(depositAmount)}</Text>
            <View style={styles.timer}>
              <Ionicons name="time-outline" size={18} color={paymentExpired ? bk.c.danger : bk.c.goldSoft} />
              <Text style={[styles.timerText, paymentExpired && styles.expiredText]}>
                {paymentExpired ? 'Payment time expired' : `Slot reserved for ${countdown}`}
              </Text>
            </View>
          </View>

          <View style={styles.card}>
            <StatusSteps steps={['Request sent', 'Barber accepted', 'Pay the deposit', 'Booking confirmed']} current={2} />
          </View>

          <View style={styles.card}>
            <SummaryRow icon="storefront-outline" label="Salon" value={salon?.name} />
            <SummaryRow icon="person-outline" label="Barber" value={barberName} />
            <SummaryRow icon="calendar-outline" label="Date" value={formatDate(booking.date || booking.bookingDate)} />
            <SummaryRow icon="time-outline" label="Time" value={formatTime(booking.startTime) || '-'} />
            <SummaryRow icon="hourglass-outline" label="Duration" value={minutes ? formatDuration(minutes) : ''} />
          </View>

          <View style={styles.card}>
            {services.map((service, index) => (
              <Row key={service.serviceId || index} label={service.name || 'Service'} value={money(service.price)} />
            ))}
            <View style={styles.divider} />
            {(Number(booking?.discountAmount) > 0 || Number(booking?.serviceDiscountAmount) > 0) && Number.isFinite(Number(booking?.subtotal)) && (
              <>
                <Row label="Services" value={money(Number.isFinite(Number(booking.originalSubtotal)) ? Number(booking.originalSubtotal) : Number(booking.subtotal))} />
                {Number(booking.serviceDiscountAmount) > 0 && (
                  <Row label="Salon discount" value={'- ' + money(Number(booking.serviceDiscountAmount))} />
                )}
                {Number(booking.discountAmount) > 0 && (
                  <Row label={'Points discount' + (Number(booking.pointsRedeemed) > 0 ? ' (' + booking.pointsRedeemed + ')' : '')}
                    value={'- ' + money(Number(booking.discountAmount))} />
                )}
              </>
            )}
            <Row label="Total" value={money(totalAmount)} />
            <Row label="Remaining at the salon" value={money(totalAmount - depositAmount)} />
            <Row label="Deposit now" value={money(depositAmount)} bold />
          </View>

          <Text style={styles.title}>Card details</Text>
          <PaymentFields form={form} />

          <View style={styles.notice}>
            <Ionicons name="information-circle-outline" size={16} color={bk.c.muted} />
            <Text style={styles.noticeText}>Demo payment only. No real card transaction will occur.</Text>
          </View>
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: insets.bottom + bk.spacing.md }]}>
          <Pressable accessibilityRole="button" style={press([styles.payButton, off && styles.disabled])}
            onPress={handlePayment} disabled={off}>
            {paying ? (
              <ActivityIndicator color={bk.c.onGold} />
            ) : (
              <>
                <Ionicons name="lock-closed" size={16} color={bk.c.onGold} />
                <Text style={styles.payText}>{uncertain ? 'Check My Bookings' : paymentExpired ? 'Payment expired' : `Pay ${money(depositAmount)}`}</Text>
              </>
            )}
          </Pressable>
          {paymentExpired && (
            <Pressable accessibilityRole="button" onPress={() => navigation.goBack()} style={press(styles.returnButton)}>
              <Text style={styles.link}>Return to bookings</Text>
            </Pressable>
          )}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
};

const { c, spacing: p } = bk;
const styles = StyleSheet.create({
  screen: bk.screen,
  flex: { flex: 1 },
  content: bk.content,
  center: { ...bk.screen, alignItems: 'center', justifyContent: 'center', gap: p.md, padding: p.xl },
  title: bk.heading,
  body: { ...bk.body, textAlign: 'center' },
  due: { ...bk.card, borderColor: c.gold, alignItems: 'center', padding: p.xl, gap: p.xs },
  dueExpired: { borderColor: c.danger },
  amount: { ...bk.type.title, fontSize: 36, lineHeight: 44, color: c.goldSoft },
  timer: { flexDirection: 'row', alignItems: 'center', gap: p.sm },
  timerText: { ...bk.label, fontVariant: ['tabular-nums'] },
  expiredText: { color: c.danger },
  card: { ...bk.card, padding: p.lg },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: p.md, paddingVertical: p.xs },
  muted: { ...bk.muted, flexShrink: 1 },
  value: bk.label,
  valueBold: { ...bk.heading, color: c.goldSoft },
  divider: { height: 1, backgroundColor: c.border, marginVertical: p.sm },
  notice: { flexDirection: 'row', alignItems: 'center', gap: p.sm },
  noticeText: { ...bk.muted, flex: 1 },
  footer: bk.footer,
  payButton: { ...bk.primary, alignSelf: 'stretch' },
  payText: bk.primaryText,
  disabled: bk.off,
  returnButton: { minHeight: bk.minTouchSize, alignItems: 'center', justifyContent: 'center' },
  link: bk.link,
});

export default PaymentScreen;
