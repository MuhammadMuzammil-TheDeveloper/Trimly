import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, StatusBar, RefreshControl, ActivityIndicator, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import TodayAppointmentCard from '../../components/Barber/TodayAppointmentCard';
import BarberHeader from '../../components/Barber/BarberHeader';
import BarberMenu from '../../components/Barber/BarberMenu';
import StatusChip from '../../components/Barber/StatusChip';
import { karachiTime } from '../../utils/bookingUtils';
import { serverNow } from '../../utils/serverClock';
import BreakModal from '../../components/Barber/BreakModal';
import RiskBadge from '../../components/Barber/RiskBadge';
import { riskView } from '../../utils/noShowRisk';
import Colors from '../../constants/Colors';
import useAuthStore from '../../store/useAuthStore';
import useBarberStore from '../../store/useBarberStore';
import { t } from '../../utils/barberText';

const SLOT = {
  AVAILABLE: { bg: '#1F4D36', label: 'Free' },
  BOOKED: { bg: '#6E2B2B', label: 'Booked' },
  OTHER: { bg: '#4A4A4A', label: 'Unavailable' },
};

// Booking statuses that mean a customer has taken the slot
const TAKEN = ['BOOKED', 'PENDING', 'PENDING_BARBER_APPROVAL', 'ACCEPTED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'HELD', 'RESERVED'];

const getSlotStyle = (slot) => {
  const status = String(slot.status).toUpperCase();
  if (TAKEN.includes(status) || slot.bookingId || slot.booking) return SLOT.BOOKED;
  return SLOT[status] || SLOT.OTHER;
};

const getGreeting = () => {
  const h = new Date().getHours();
  if (h < 12) return t('Good morning');
  if (h < 17) return t('Good afternoon');
  return t('Good evening');
};

const formatMoney = (n) => `Rs ${Number(n || 0).toLocaleString('en-PK')}`;

const SectionHeader = ({ title, action }) => (
  <View style={styles.sectionHeader}>
    <Text style={styles.sectionTitle}>{title}</Text>
    {action ? <Text style={styles.muted}>{action}</Text> : null}
  </View>
);

export default function BarberDashboardScreen({ navigation }) {
  const { user } = useAuthStore();
  const {
    appointments, dashboardLoading, dashboardError, dashboardLoaded, fetchDashboard, setAvailable,
    dailyTimeline, timelineLoading, timelineError, fetchDailyTimeline, activeBreak, fetchActiveBreak,
    incomingBookingRequest: request, clearIncomingBookingRequest, barberProfile, fetchMyProfile,
  } = useBarberStore();

  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(serverNow());
  const [breakVisible, setBreakVisible] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);

  useEffect(() => {
    if (!request?.holdExpiresAt) return;
    setNow(serverNow());
    const timer = setInterval(() => setNow(serverNow()), 1000);
    return () => clearInterval(timer);
  }, [request?.holdExpiresAt]);

  useEffect(() => {
    setAvailable(user?.barberProfile?.isAvailable);
    fetchDashboard();
    fetchDailyTimeline();
    fetchActiveBreak();
  }, [user?.barberProfile?.isAvailable, setAvailable, fetchDashboard, fetchDailyTimeline, fetchActiveBreak]);

  // New requests are received globally (useBarberIncomingRequests)
  // so they also reach the barber on other screens.

  // The availability switch shows what the owner set; it is read with the barber's own profile.
  useEffect(() => {
    fetchMyProfile?.();
  }, [fetchMyProfile]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([fetchDashboard(), fetchDailyTimeline(), fetchActiveBreak(), fetchMyProfile?.()]);
    } finally {
      setRefreshing(false);
    }
  };

  const sorted = useMemo(
    () => [...appointments].sort((a, b) => new Date(a.startTime) - new Date(b.startTime)),
    [appointments]
  );

  // A failed first load is not an empty day: the counts are unknown.
  const unknown = !!dashboardError && !dashboardLoaded;

  const nowHM = karachiTime();
  const onBreak = activeBreak && activeBreak.startTime <= nowHM && activeBreak.endTime > nowHM;

  // Where the barber stands right now, from existing data only: the break and today's timeline.
  const status = (() => {
    if (onBreak) return { kind: 'break', text: t('On break until {time}', { time: activeBreak.endTime }) };
    if (!dailyTimeline) return null;
    if (dailyTimeline.isUnavailable) {
      return { kind: 'off', text: `${t('Unavailable')}${dailyTimeline.unavailabilityReason ? `: ${dailyTimeline.unavailabilityReason}` : ''}` };
    }
    if (!dailyTimeline.isWorkingDay) return { kind: 'off', text: t('Off today') };
    const hours = dailyTimeline.workingHours;
    return { kind: 'working', text: t('Working {from} to {to}', { from: hours?.start || '--:--', to: hours?.end || '--:--' }) };
  })();
  const canBreak = !!dailyTimeline?.isWorkingDay || onBreak;

  const reviewRequest = () => {
    const bookingId = request.bookingId || request._id;
    if (!bookingId) return;
    navigation.navigate('BookingRequestDetails', { bookingId });
    clearIncomingBookingRequest();
  };

  const renderRequest = () => {
    if (!request) return null;
    const left = Math.max(0, Math.ceil((new Date(request.holdExpiresAt) - now) / 1000)) || 0;
    const time = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    const services = (request.services || []).map((s) => s.name).join(', ');

    return (
      <View style={styles.request}>
        <View style={styles.requestTop}>
          <Text style={styles.requestName} numberOfLines={1}>{request.customer?.name || t('Customer')}</Text>
          <Text style={styles.requestTimer}>{left ? time : t('Expired')}</Text>
        </View>
        <Text style={styles.requestText}>{services || t('Service not available')}</Text>
        <Text style={styles.requestText}>
          {request.date}, {request.startTime} to {request.endTime}
        </Text>
        <View style={styles.requestBottom}>
          <Text style={styles.requestAmount}>{formatMoney(request.totalAmount)}</Text>
          <TouchableOpacity style={styles.requestButton} onPress={reviewRequest} accessibilityRole="button">
            <Text style={styles.requestButtonText}>{t('Review request')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  // Free and booked hours of today, from the timeline.
  const renderHours = () => {
    const slots = dailyTimeline?.timeline || [];
    let body;

    if (!dailyTimeline) {
      if (timelineLoading) body = <ActivityIndicator color={Colors.secondary} />;
      else if (timelineError) {
        body = (
          <TouchableOpacity onPress={() => fetchDailyTimeline()} accessibilityRole="button">
            <Text style={styles.error}>{timelineError}</Text>
            <Text style={styles.link}>{t('Try again')}</Text>
          </TouchableOpacity>
        );
      } else return null;
    } else if (!dailyTimeline.isWorkingDay) {
      body = <Text style={styles.muted}>{t('You are off today.')}</Text>;
    } else if (!slots.length) {
      body = <Text style={styles.muted}>{t('No time slots for today.')}</Text>;
    } else {
      body = (
        <>
          <View style={styles.slots}>
            {slots.map((slot, i) => {
              const s = getSlotStyle(slot);
              // Only a real booking the customer has not reached yet carries a risk badge.
              // That row is full width so the badge can be read and tapped.
              const risky = !!slot.bookingId && !!riskView(slot, slot.status);
              return (
                <View key={`${slot.time}-${i}`} style={[styles.slotWrap, risky && styles.slotWrapWide]}>
                  <View style={[styles.slot, { backgroundColor: s.bg }, risky && styles.slotWide]}>
                    <View style={risky ? styles.slotWideText : undefined}>
                      <Text style={styles.slotTime}>{slot.time}</Text>
                      <Text style={styles.slotLabel}>{t(s.label)}</Text>
                    </View>
                    {risky && <RiskBadge booking={slot} status={slot.status} />}
                  </View>
                </View>
              );
            })}
          </View>
          <View style={styles.legend}>
            {Object.values(SLOT).map((item) => (
              <View key={item.label} style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: item.bg }]} />
                <Text style={styles.muted}>{t(item.label)}</Text>
              </View>
            ))}
          </View>
        </>
      );
    }

    return (
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>{t("Today's hours")}</Text>
          {dailyTimeline?.isWorkingDay ? (
            <Text style={styles.muted}>{t('{n} booked', { n: dailyTimeline.totalBookings ?? 0 })}</Text>
          ) : null}
        </View>
        <View style={styles.cardBody}>{body}</View>
        {dailyTimeline && timelineError ? (
          <Text style={styles.error}>{t('Could not refresh: {error}', { error: timelineError })}</Text>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={Colors.primary} />
      <BarberHeader navigation={navigation} onMenuPress={() => setMenuVisible(true)} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.secondary} colors={[Colors.secondary]} />
        }
      >
        <Text style={styles.date}>
          {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
        </Text>
        <Text style={styles.greeting} numberOfLines={1}>
          {getGreeting()}, {(user?.name || 'Barber').split(' ')[0]}
        </Text>
        {!unknown && (
          <Text style={styles.count}>
            {t(appointments.length === 1 ? '{n} appointment today' : '{n} appointments today', { n: appointments.length })}
          </Text>
        )}

        <View style={styles.statusRow}>
          {status ? <StatusChip kind={status.kind} text={status.text} /> : null}
          {canBreak && (
            <TouchableOpacity style={styles.breakButton} activeOpacity={0.85} onPress={() => setBreakVisible(true)}
              accessibilityRole="button">
              <Ionicons name="cafe-outline" size={17} color={Colors.accent} />
              <Text style={styles.breakButtonText}>{onBreak ? t('Manage break') : t('Take a break')}</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Shown, not editable: only the salon owner switches availability. */}
        {typeof barberProfile?.isAvailable === 'boolean' && (
          <View style={styles.availability}>
            <View style={styles.availabilityText}>
              <Text style={styles.availabilityTitle}>
                {barberProfile.isAvailable ? t('Available for bookings') : t('Not taking bookings')}
              </Text>
              <Text style={styles.muted}>{t('Only your salon owner can change this.')}</Text>
            </View>
            <Switch value={barberProfile.isAvailable} disabled accessibilityLabel="Available for bookings, set by your salon owner" />
          </View>
        )}

        {renderRequest()}

        {dashboardLoading && !refreshing ? (
          <ActivityIndicator color={Colors.secondary} style={{ marginVertical: 60 }} />
        ) : unknown ? (
          <View style={[styles.card, styles.center, styles.spaced]}>
            <MaterialCommunityIcons name="cloud-alert" size={28} color={Colors.error} />
            <Text style={styles.cardTitle}>{t("Today's appointments could not be loaded")}</Text>
            <Text style={[styles.muted, styles.centerText]}>{dashboardError}</Text>
            <TouchableOpacity style={styles.retry} activeOpacity={0.85} onPress={() => fetchDashboard()}
              accessibilityRole="button">
              <Text style={styles.retryText}>{t('Try again')}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {!!dashboardError && (
              <TouchableOpacity style={styles.stale} onPress={() => fetchDashboard()} accessibilityRole="button"
                accessibilityLabel={`Not refreshed: ${dashboardError}. Try again`}>
                <Text style={styles.error}>{t('Not refreshed: {error}', { error: dashboardError })}</Text>
                <Text style={styles.link}>{t('Try again')}</Text>
              </TouchableOpacity>
            )}

            <SectionHeader title={t("Today's schedule")} action={sorted.length ? t('{n} total', { n: sorted.length }) : null} />
            {sorted.length ? (
              sorted.map((a) => (
                <TodayAppointmentCard
                  key={a._id || a.id}
                  appointment={a}
                  onPress={() => navigation.navigate('Appointments', {
                    screen: 'AppointmentDetails', initial: false, params: { appointmentId: a._id || a.id },
                  })}
                />
              ))
            ) : (
              <View style={[styles.card, styles.center]}>
                <MaterialCommunityIcons name="calendar-blank-outline" size={28} color={Colors.textMuted} />
                <Text style={styles.cardTitle}>{t('No appointments today')}</Text>
                <Text style={styles.muted}>{t('Your schedule is currently empty.')}</Text>
              </View>
            )}

            <View style={styles.spaced}>{renderHours()}</View>
          </>
        )}
      </ScrollView>

      <BreakModal visible={breakVisible} onClose={() => setBreakVisible(false)} />
      <BarberMenu visible={menuVisible} onClose={() => setMenuVisible(false)} navigation={navigation} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: Colors.primary },
  scroll: { flex: 1, backgroundColor: Colors.background },
  content: { padding: 18, paddingBottom: 40 },

  greeting: { color: Colors.text, fontSize: 26, fontWeight: '700', fontFamily: 'serif', marginTop: 2 },
  date: { color: Colors.textSecondary, fontSize: 13, marginTop: 2 },
  count: { color: Colors.textGold, fontSize: 14, fontWeight: '600', marginTop: 6 },
  muted: { color: Colors.textSecondary, fontSize: 12 },
  link: { color: Colors.textGold, fontSize: 13, fontWeight: '700' },
  error: { color: '#B33A3A', fontSize: 12, marginVertical: 6 },
  centerText: { textAlign: 'center', marginTop: 4 },
  center: { alignItems: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  spaced: { marginTop: 22 },

  availability: {
    flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14, padding: 14, borderRadius: 16,
    backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border,
  },
  availabilityText: { flex: 1 },
  availabilityTitle: { color: Colors.text, fontSize: 15, fontWeight: '700', marginBottom: 2 },

  statusRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 16 },
  breakButton: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 16,
    borderRadius: 22, backgroundColor: Colors.primary,
  },
  breakButtonText: { color: Colors.accent, fontSize: 13, fontWeight: '800' },

  retry: { minHeight: 44, minWidth: 120, marginTop: 12, paddingHorizontal: 20, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary },
  retryText: { color: Colors.accent, fontSize: 14, fontWeight: '800' },
  stale: { marginTop: 16, minHeight: 44, paddingVertical: 4, justifyContent: 'center' },

  card: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderRadius: 18, padding: 16 },
  cardTitle: { color: Colors.text, fontSize: 16, fontWeight: '700', marginBottom: 3 },
  cardBody: { marginTop: 14 },
  legend: { flexDirection: 'row', gap: 16, marginTop: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 9, height: 9, borderRadius: 3 },

  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 26, marginBottom: 12 },
  sectionTitle: { color: Colors.text, fontSize: 18, fontWeight: '700', fontFamily: 'serif' },

  request: { backgroundColor: Colors.primary, borderRadius: 16, padding: 16, marginTop: 18 },
  requestTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  requestName: { flex: 1, color: Colors.white, fontSize: 18, fontWeight: '700', marginRight: 10 },
  requestTimer: { color: Colors.accent, fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  requestText: { color: Colors.white, opacity: 0.75, fontSize: 13, marginTop: 3 },
  requestBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 },
  requestAmount: { color: Colors.white, fontSize: 17, fontWeight: '700' },
  requestButton: { backgroundColor: Colors.accent, borderRadius: 10, minHeight: 44, paddingHorizontal: 18, justifyContent: 'center' },
  requestButtonText: { color: Colors.primary, fontSize: 13, fontWeight: '800' },

  slots: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3 },
  slotWrap: { width: '33.333%', padding: 3 },
  slotWrapWide: { width: '100%' },
  slotWide: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, minHeight: 52 },
  slotWideText: { alignItems: 'flex-start' },
  slot: { borderRadius: 8, paddingVertical: 9, alignItems: 'center' },
  slotTime: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  slotLabel: { color: '#FFFFFF', opacity: 0.7, fontSize: 10, marginTop: 2 },

});
