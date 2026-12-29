import React from 'react';
import { Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';

import { bk, press } from '../../../constants/bookingTheme';
import SummaryRow from '../../../components/Customer/booking/SummaryRow';
import { bookingCard } from '../../../utils/bookingCard';
import { rupees } from '../../../utils/formatMoney';

const formatDate = (date) => {
  const parsed = new Date(`${String(date || '').slice(0, 10)}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? ''
    : parsed.toLocaleDateString('en-PK', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
};

const BookingConfirmationScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();

  // The booking is the one that was just paid for; its rows are left out if it was not passed on.
  const { appointmentCode, booking } = route.params || {};
  const card = booking ? bookingCard(booking) : null;
  const paid = Number(booking?.depositAmount);
  const total = Number(booking?.totalAmount);

  const handleViewBookings = () => {
    navigation.reset({
      index: 0,
      routes: [
        {
          name: 'Customer',
          state: {
            routes: [{ name: 'CustomerTabs', state: { routes: [{ name: 'Bookings' }] } }],
          },
        },
      ],
    });
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={bk.c.background} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.icon}>
          <Ionicons name="checkmark" size={44} color={bk.c.onGold} />
        </View>
        <Text style={styles.heading} accessibilityRole="header">Booking confirmed</Text>
        <Text style={styles.subtitle}>Your deposit is paid. Show this code at the salon.</Text>

        {/* The appointment ticket: the code on top, what it is for underneath. */}
        <View style={styles.ticket}>
          <View style={styles.codeArea}>
            <Text style={styles.muted}>Appointment code</Text>
            <Text selectable style={styles.code}>{appointmentCode || 'Not available'}</Text>
            {!!appointmentCode && <Text style={styles.muted}>Press and hold the code to copy it.</Text>}
          </View>
          {!!card && (
            <View style={styles.details}>
              <SummaryRow icon="storefront-outline" label="Salon" value={card.salon?.name || booking.branchName || booking.salonName} />
              <SummaryRow icon="cut-outline" label="Service" value={card.services.map(item => item?.name).filter(Boolean).join(', ')} />
              <SummaryRow icon="person-outline" label="Barber" value={card.barberName} />
              <SummaryRow icon="calendar-outline" label="Date" value={formatDate(card.bookingDate)} />
              <SummaryRow icon="time-outline" label="Time" value={booking.startTime} />
              <SummaryRow icon="card-outline" label="Paid" value={paid > 0 ? rupees(paid) + ' deposit' : ''} />
              <SummaryRow icon="cash-outline" label="At salon" value={paid > 0 && total >= paid ? rupees(total - paid) : ''} />
            </View>
          )}
        </View>

        <Pressable accessibilityRole="button" style={press(styles.button)} onPress={handleViewBookings}>
          <Text style={styles.buttonText}>View my bookings</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
};

const { c, spacing: p, radius: r } = bk;
const styles = StyleSheet.create({
  container: bk.screen,
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: p.xl, gap: p.md },
  icon: { width: 76, height: 76, borderRadius: r.pill, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' },
  heading: { ...bk.type.title, color: c.text, textAlign: 'center' },
  subtitle: { ...bk.body, textAlign: 'center' },
  ticket: { ...bk.card, alignSelf: 'stretch', borderColor: c.gold, overflow: 'hidden' },
  codeArea: { alignItems: 'center', padding: p.xl, gap: p.xs, backgroundColor: c.raised },
  muted: bk.muted,
  code: { ...bk.type.title, color: c.goldSoft, letterSpacing: 2, textAlign: 'center' },
  details: { paddingHorizontal: p.lg, paddingVertical: p.sm, borderTopWidth: 1, borderStyle: 'dashed', borderColor: c.gold },
  button: { ...bk.primary, alignSelf: 'stretch' },
  buttonText: bk.primaryText,
});

export default BookingConfirmationScreen;
