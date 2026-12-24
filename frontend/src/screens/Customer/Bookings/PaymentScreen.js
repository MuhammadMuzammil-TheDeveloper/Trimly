import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator, Alert, KeyboardAvoidingView, Platform, StatusBar } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';

import Colors from '../../../constants/Colors';
import useAuthStore from '../../../store/useAuthStore';
import { customerAction, paymentOpen, actionError } from '../../../services/appointmentActions';
import { accountId } from '../../../utils/noticeRoute';
import { serverNow } from '../../../utils/serverClock';

const ERROR = '#B33A3A';
const money = (n) => `Rs ${Number(n || 0).toLocaleString('en-PK')}`;

const Field = ({ label, error, style, ...props }) => (
  <View style={style}>
    <Text style={styles.label}>{label}</Text>
    <TextInput
      style={[styles.input, error && styles.inputError]}
      placeholderTextColor={Colors.textMuted}
      {...props}
    />
    {error ? <Text style={styles.error}>{error}</Text> : null}
  </View>
);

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

  const [cardholder, setCardholder] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvv, setCvv] = useState('');
  const [errors, setErrors] = useState({});
  const [paying, setPaying] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(null);

  const totalAmount = Number(booking?.totalAmount || 0);
  const depositAmount = Number(booking?.depositAmount || 0);
  const services = booking?.services || [];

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

  const digits = cardNumber.replace(/\s/g, '');
  const brand = digits[0] === '4' ? 'VISA' : /^5[1-5]/.test(digits) ? 'MASTERCARD' : 'CARD';
  const previewNumber = digits.padEnd(16, '•').replace(/(.{4})/g, '$1 ').trim();

  const validate = () => {
    const next = {};
    if (!/^[a-zA-Z ]+$/.test(cardholder.trim())) next.cardholder = 'Enter the name as shown on the card.';
    if (digits.length !== 16) next.cardNumber = 'Enter a 16 digit card number.';

    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry)) next.expiry = 'Use MM/YY.';
    else {
      const [month, year] = expiry.split('/').map(Number);
      const now = new Date();
      if (new Date(2000 + year, month) <= new Date(now.getFullYear(), now.getMonth())) next.expiry = 'Card has expired.';
    }

    if (!/^\d{3,4}$/.test(cvv)) next.cvv = 'Enter 3 or 4 digits.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handlePayment = async () => {
    if (!bookingId || !token) {
      Alert.alert('Error', 'Booking or authentication information is missing.');
      return;
    }

    const current = () => navigation.isFocused() && accountId(useAuthStore.getState().user) === owner;
    if (locked.current || !current()) return;
    if (!paymentOpen(booking)) {
      Alert.alert('Payment unavailable', 'Check the latest status in My Bookings.');
      return;
    }
    if (!validate()) return;
    locked.current = true;
    setPaying(true);
    setCardholder('');
    setCardNumber('');
    setExpiry('');
    setCvv('');
    try {
      const result = await customerAction(booking, owner, 'PAY', current);
      if (current()) navigation.replace('BookingConfirmation', {
        bookingId, appointmentCode: result.appointmentCode,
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

  const setField = (setter, key) => (value) => {
    setter(value);
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  if (!bookingId) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.center}>
          <Text style={styles.title}>Booking unavailable</Text>
          <Text style={[styles.muted, { marginVertical: 10 }]}>Please return and select your booking again.</Text>
          <TouchableOpacity style={styles.payButton} onPress={() => navigation.goBack()}>
            <Text style={styles.payText}>Go back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={Colors.primary} />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={10}>
          <Ionicons name="arrow-back" size={23} color={Colors.white} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Checkout</Text>
        <View style={styles.secure}>
          <Ionicons name="lock-closed" size={12} color={Colors.accent} />
          <Text style={styles.secureText}>Secure</Text>
        </View>
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.body} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {/* Amount due */}
          <View style={styles.hero}>
            <Text style={styles.heroLabel}>Deposit due now</Text>
            <Text style={styles.heroAmount}>{money(depositAmount)}</Text>
            <View style={[styles.timer, paymentExpired && styles.timerExpired]}>
              <Ionicons name="time-outline" size={14} color={paymentExpired ? '#FFB4B4' : Colors.accent} />
              <Text style={[styles.timerText, paymentExpired && { color: '#FFB4B4' }]}>
                {paymentExpired ? 'Payment time expired' : `Slot reserved for ${countdown}`}
              </Text>
            </View>
          </View>

          {/* Order summary */}
          <Text style={styles.section}>Order summary</Text>
          <View style={styles.card}>
            {services.map((service, index) => (
              <View key={service.serviceId || index} style={styles.row}>
                <View style={styles.flex}>
                  <Text style={styles.value}>{service.name || 'Service'}</Text>
                  <Text style={styles.muted}>{service.durationMinutes || 0} min</Text>
                </View>
                <Text style={styles.value}>{money(service.price)}</Text>
              </View>
            ))}
            <View style={styles.divider} />
            <Row label="Date" value={formatDate(booking.date || booking.bookingDate)} />
            <Row label="Time" value={formatTime(booking.startTime) || '-'} />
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
            <Row label="Deposit" value={money(depositAmount)} bold />
          </View>

          {/* Card details */}
          <Text style={styles.section}>Payment method</Text>
          <View style={styles.preview}>
            <View style={styles.previewTop}>
              <Ionicons name="card" size={26} color={Colors.accent} />
              <Text style={styles.brand}>{brand}</Text>
            </View>
            <Text style={styles.previewNumber}>{previewNumber}</Text>
            <View style={styles.previewBottom}>
              <Text style={styles.previewText} numberOfLines={1}>{cardholder.trim().toUpperCase() || 'CARDHOLDER NAME'}</Text>
              <Text style={styles.previewText}>{expiry || 'MM/YY'}</Text>
            </View>
          </View>

          <View style={styles.card}>
            <Field label="Cardholder name" placeholder="Name on card" value={cardholder} onChangeText={setField(setCardholder, 'cardholder')} autoCapitalize="words" error={errors.cardholder} />
            <Field
              style={styles.gap}
              label="Card number"
              placeholder="0000 0000 0000 0000"
              value={cardNumber}
              onChangeText={setField((v) => setCardNumber(v.replace(/\D/g, '').slice(0, 16).replace(/(.{4})/g, '$1 ').trim()), 'cardNumber')}
              keyboardType="number-pad"
              maxLength={19}
              error={errors.cardNumber}
            />
            <View style={[styles.inputRow, styles.gap]}>
              <Field
                style={styles.flex}
                label="Expiry"
                placeholder="MM/YY"
                value={expiry}
                onChangeText={setField((v) => {
                  const d = v.replace(/\D/g, '').slice(0, 4);
                  setExpiry(d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d);
                }, 'expiry')}
                keyboardType="number-pad"
                maxLength={5}
                error={errors.expiry}
              />
              <Field
                style={styles.flex}
                label="CVV"
                placeholder="123"
                value={cvv}
                onChangeText={setField((v) => setCvv(v.replace(/\D/g, '').slice(0, 4)), 'cvv')}
                keyboardType="number-pad"
                secureTextEntry
                maxLength={4}
                error={errors.cvv}
              />
            </View>
          </View>

          <View style={styles.notice}>
            <Ionicons name="information-circle-outline" size={16} color={Colors.textSecondary} />
            <Text style={styles.noticeText}>Demo payment only. No real card transaction will occur.</Text>
          </View>
        </ScrollView>

        {/* Pay bar */}
        <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
          <TouchableOpacity style={[styles.payButton, (paying || uncertain || paymentExpired) && styles.disabled]} onPress={handlePayment} disabled={paying || uncertain || paymentExpired} activeOpacity={0.85}>
            {paying ? (
              <ActivityIndicator color={Colors.accent} />
            ) : (
              <>
                <Ionicons name="lock-closed" size={16} color={Colors.accent} />
                <Text style={styles.payText}>{uncertain ? 'Check My Bookings' : paymentExpired ? 'Payment expired' : `Pay ${money(depositAmount)}`}</Text>
              </>
            )}
          </TouchableOpacity>
          {paymentExpired && (
            <TouchableOpacity onPress={() => navigation.goBack()} style={styles.returnButton}>
              <Text style={styles.link}>Return to bookings</Text>
            </TouchableOpacity>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: Colors.primary },
  flex: { flex: 1 },
  body: { flex: 1, backgroundColor: Colors.background },
  content: { padding: 18, paddingBottom: 24 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 25, backgroundColor: Colors.background },

  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 16 },
  headerTitle: { color: Colors.white, fontSize: 19, fontWeight: '700', fontFamily: 'serif' },
  secure: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  secureText: { color: Colors.accent, fontSize: 12, fontWeight: '700' },

  hero: { backgroundColor: Colors.primary, borderRadius: 18, padding: 20, alignItems: 'center' },
  heroLabel: { color: Colors.white, opacity: 0.7, fontSize: 13 },
  heroAmount: { color: Colors.white, fontSize: 36, fontWeight: '800', marginVertical: 6 },
  timer: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6, marginTop: 4 },
  timerExpired: { backgroundColor: 'rgba(179,58,58,0.3)' },
  timerText: { color: Colors.accent, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },

  section: { color: Colors.text, fontSize: 17, fontWeight: '700', marginTop: 24, marginBottom: 12 },
  card: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderRadius: 16, padding: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 5 },
  muted: { color: Colors.textSecondary, fontSize: 12 },
  value: { color: Colors.text, fontSize: 14, fontWeight: '600' },
  valueBold: { fontSize: 16, fontWeight: '800', color: Colors.textGold },
  divider: { height: 1, backgroundColor: Colors.border, marginVertical: 10 },

  preview: { backgroundColor: Colors.primary, borderRadius: 16, padding: 18, marginBottom: 14 },
  previewTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { color: Colors.white, fontSize: 12, fontWeight: '800', letterSpacing: 1.2 },
  previewNumber: { color: Colors.white, fontSize: 20, fontWeight: '600', letterSpacing: 2, marginVertical: 22, fontVariant: ['tabular-nums'] },
  previewBottom: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  previewText: { color: Colors.white, opacity: 0.8, fontSize: 12, fontWeight: '600', flexShrink: 1 },

  label: { color: Colors.text, fontSize: 13, fontWeight: '600', marginBottom: 7 },
  input: { height: 48, backgroundColor: Colors.background, borderWidth: 1, borderColor: Colors.border, borderRadius: 10, paddingHorizontal: 13, fontSize: 14, color: Colors.text },
  inputError: { borderColor: ERROR },
  error: { color: ERROR, fontSize: 11, marginTop: 5 },
  gap: { marginTop: 14 },
  inputRow: { flexDirection: 'row', gap: 12 },

  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 },
  noticeText: { flex: 1, color: Colors.textSecondary, fontSize: 11 },

  footer: { backgroundColor: Colors.surface, borderTopWidth: 1, borderTopColor: Colors.border, paddingHorizontal: 18, paddingTop: 12 },
  payButton: { height: 52, backgroundColor: Colors.primary, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, alignSelf: 'stretch' },
  payText: { color: Colors.accent, fontSize: 15, fontWeight: '800' },
  disabled: { opacity: 0.55 },
  returnButton: { alignItems: 'center', paddingTop: 12 },
  link: { color: Colors.textGold, fontSize: 13, fontWeight: '700' },
  title: { color: Colors.text, fontSize: 20, fontWeight: '700' },
});

export default PaymentScreen;