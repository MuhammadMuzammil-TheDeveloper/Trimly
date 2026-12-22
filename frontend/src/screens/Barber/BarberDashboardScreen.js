import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, StatusBar, RefreshControl, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import TodayAppointmentCard from '../../components/Barber/TodayAppointmentCard';
import BarberHeader from '../../components/Barber/BarberHeader';
import { karachiTime } from '../../utils/bookingUtils';
import { serverNow } from '../../utils/serverClock';
import BreakModal from '../../components/Barber/BreakModal';
import RiskBadge from '../../components/Barber/RiskBadge';
import { riskView } from '../../utils/noShowRisk';
import Colors from '../../constants/Colors';
import useAuthStore from '../../store/useAuthStore';
import useBarberStore from '../../store/useBarberStore';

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
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
};

const formatMoney = (n) => `Rs ${Number(n || 0).toLocaleString('en-PK')}`;

const Stat = ({ icon, value, label }) => (
  <View style={styles.stat}>
    <View style={styles.iconBox}>
      <MaterialCommunityIcons name={icon} size={18} color={Colors.textGold} />
    </View>
    <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    <Text style={styles.muted}>{label}</Text>
  </View>
);

const SectionHeader = ({ title, action, onPress }) => (
  <View style={styles.sectionHeader}>
    <Text style={styles.sectionTitle}>{title}</Text>
    {action ? (
      <TouchableOpacity onPress={onPress} disabled={!onPress} hitSlop={10}>
        <Text style={onPress ? styles.link : styles.muted}>{action}</Text>
      </TouchableOpacity>
    ) : null}
  </View>
);

const QuickButton = ({ icon, label, onPress }) => (
  <TouchableOpacity style={styles.quickButton} activeOpacity={0.85} onPress={onPress}>
    <Ionicons name={icon} size={17} color={Colors.textGold} />
    <Text style={styles.quickText}>{label}</Text>
  </TouchableOpacity>
);

export default function BarberDashboardScreen({ navigation }) {
  const { user } = useAuthStore();
  const {
    appointments, stats, dashboardLoading, dashboardError, dashboardLoaded, fetchDashboard, setAvailable,
    dailyTimeline, timelineLoading, timelineError, fetchDailyTimeline, activeBreak, fetchActiveBreak,
    incomingBookingRequest: request, clearIncomingBookingRequest,
  } = useBarberStore();

  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(serverNow());
  const [breakVisible, setBreakVisible] = useState(false);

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

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([fetchDashboard(), fetchDailyTimeline(), fetchActiveBreak()]);
    } finally {
      setRefreshing(false);
    }
  };

  const sorted = useMemo(
    () => [...appointments].sort((a, b) => new Date(a.startTime) - new Date(b.startTime)),
    [appointments]
  );

  // A failed first load is not an empty day: the counts and earnings are unknown.
  const unknown = !!dashboardError && !dashboardLoaded;
  const total = stats.total || appointments.length;
  const completed = stats.completed || appointments.filter((a) => a.status === 'COMPLETED').length;
  const weekly = stats.weekly || [];
  const maxCount = Math.max(...weekly.map((w) => w.count), 1);
  const weekTotal = weekly.reduce((sum, w) => sum + w.count, 0);
  const todayIndex = (new Date().getDay() + 6) % 7;

  const nowHM = karachiTime();
  const onBreak = activeBreak && activeBreak.startTime <= nowHM && activeBreak.endTime > nowHM;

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
          <Text style={styles.requestName} numberOfLines={1}>{request.customer?.name || 'Customer'}</Text>
          <Text style={styles.requestTimer}>{left ? time : 'Expired'}</Text>
        </View>
        <Text style={styles.requestText}>{services || 'Service not available'}</Text>
        <Text style={styles.requestText}>
          {request.date}, {request.startTime} to {request.endTime}
        </Text>
        <View style={styles.requestBottom}>
          <Text style={styles.requestAmount}>{formatMoney(request.totalAmount)}</Text>
          <TouchableOpacity style={styles.requestButton} onPress={reviewRequest}>
            <Text style={styles.requestButtonText}>Review request</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderTimeline = () => {
    const slots = dailyTimeline?.timeline || [];
    const hours = dailyTimeline?.workingHours;
    let body;

    if (!dailyTimeline) {
      if (timelineLoading) body = <ActivityIndicator color={Colors.secondary} />;
      else if (timelineError) {
        body = (
          <TouchableOpacity onPress={() => fetchDailyTimeline()}>
            <Text style={styles.error}>{timelineError}</Text>
            <Text style={styles.link}>Try again</Text>
          </TouchableOpacity>
        );
      } else return null;
    } else if (!dailyTimeline.isWorkingDay) {
      body = <Text style={styles.muted}>You are off today.</Text>;
    } else if (!slots.length) {
      body = <Text style={styles.muted}>No time slots for today.</Text>;
    } else {
      body = (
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
                    <Text style={styles.slotLabel}>{s.label}</Text>
                  </View>
                  {risky && <RiskBadge booking={slot} status={slot.status} />}
                </View>
              </View>
            );
          })}
        </View>
      );
    }

    return (
      <View style={[styles.card, styles.spaced]}>
        <View style={styles.rowBetween}>
          <View>
            <Text style={styles.cardTitle}>Today's availability</Text>
            <Text style={styles.muted}>Your working hours and time slots</Text>
          </View>
          <MaterialCommunityIcons name="clock-outline" size={22} color={Colors.textGold} />
        </View>
        {dailyTimeline?.isWorkingDay && (
          <View style={styles.hours}>
            <View>
              <Text style={styles.muted}>Working hours</Text>
              <Text style={styles.hoursValue}>{hours?.start || '--:--'} to {hours?.end || '--:--'}</Text>
            </View>
            <View style={styles.center}>
              <Text style={styles.bigGold}>{dailyTimeline.totalBookings ?? 0}</Text>
              <Text style={styles.muted}>Bookings</Text>
            </View>
          </View>
        )}
        <View style={styles.cardBody}>{body}</View>
        {dailyTimeline?.isWorkingDay && slots.length > 0 && (
          <View style={styles.legend}>
            {Object.values(SLOT).map((item) => (
              <View key={item.label} style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: item.bg }]} />
                <Text style={styles.muted}>{item.label}</Text>
              </View>
            ))}
          </View>
        )}
        {(dailyTimeline?.isWorkingDay || onBreak) && (
          <TouchableOpacity style={styles.breakAction} activeOpacity={0.85} onPress={() => setBreakVisible(true)}>
            <Ionicons name="cafe-outline" size={17} color={Colors.accent} />
            <Text style={styles.breakActionText}>{onBreak ? 'Manage break' : 'Take or schedule a break'}</Text>
          </TouchableOpacity>
        )}
        {dailyTimeline && timelineError ? (
          <Text style={styles.error}>Could not refresh: {timelineError}</Text>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={Colors.primary} />
      <BarberHeader navigation={navigation} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.secondary} colors={[Colors.secondary]} />
        }
      >
        <View style={styles.rowBetween}>
          <View style={styles.flex}>
            <Text style={styles.date}>
              {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
            </Text>
            <Text style={styles.greeting} numberOfLines={1}>
              {getGreeting()}, {(user?.name || 'Barber').split(' ')[0]}
            </Text>
            {!unknown && (
              <Text style={styles.count}>
                {appointments.length} {appointments.length === 1 ? 'appointment' : 'appointments'} today
              </Text>
            )}
          </View>
        </View>

        {renderRequest()}

        {onBreak && (
          <View style={styles.breakCard}>
            <Ionicons name="cafe" size={22} color={Colors.accent} />
            <View style={styles.flex}>
              <Text style={styles.breakCardTitle}>On break until {activeBreak.endTime}</Text>
              <Text style={styles.breakCardText}>{activeBreak.reason}</Text>
            </View>
          </View>
        )}

        {dashboardLoading && !refreshing ? (
          <ActivityIndicator color={Colors.secondary} style={{ marginVertical: 60 }} />
        ) : (
          <>
            {renderTimeline()}

            {unknown ? (
              <View style={[styles.card, styles.center, styles.spaced]}>
                <MaterialCommunityIcons name="cloud-alert" size={28} color={Colors.error} />
                <Text style={styles.cardTitle}>Today's appointments could not be loaded</Text>
                <Text style={[styles.muted, styles.centerText]}>{dashboardError}</Text>
                <TouchableOpacity style={styles.retry} activeOpacity={0.85} onPress={() => fetchDashboard()}
                  accessibilityRole="button">
                  <Text style={styles.retryText}>Try again</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
            {!!dashboardError && (
              <TouchableOpacity style={styles.stale} onPress={() => fetchDashboard()} accessibilityRole="button"
                accessibilityLabel={`Not refreshed: ${dashboardError}. Try again`}>
                <Text style={styles.error}>Not refreshed: {dashboardError}</Text>
                <Text style={styles.link}>Try again</Text>
              </TouchableOpacity>
            )}

            <View style={styles.stats}>
              <Stat icon="calendar-check-outline" value={total} label="Appointments" />
              <Stat icon="check-circle-outline" value={completed} label="Completed" />
              <Stat icon="cash-multiple" value={formatMoney(stats.earnings)} label="Earnings" />
            </View>

            <SectionHeader title="Today's schedule" action={`${sorted.length} total`} />
            {sorted.length ? (
              sorted.slice(0, 4).map((a) => (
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
                <Text style={styles.cardTitle}>No appointments today</Text>
                <Text style={styles.muted}>Your schedule is currently empty.</Text>
              </View>
            )}
            <TouchableOpacity style={styles.viewAll} activeOpacity={0.85} onPress={() => navigation.navigate('Appointments')}>
              <Text style={styles.viewAllText}>View all appointments</Text>
              <Ionicons name="chevron-forward" size={15} color={Colors.primary} />
            </TouchableOpacity>

            {weekly.length > 0 && (
              <View style={[styles.card, styles.spaced]}>
                <View style={styles.rowBetween}>
                  <View>
                    <Text style={styles.cardTitle}>This week</Text>
                    <Text style={styles.muted}>Appointments per day</Text>
                  </View>
                  <View style={styles.center}>
                    <Text style={styles.bigGold}>{weekTotal}</Text>
                    <Text style={styles.muted}>Total</Text>
                  </View>
                </View>
                <View style={styles.chart}>
                  {weekly.map((w, i) => (
                    <View key={w.day} style={styles.barCol}>
                      <Text style={styles.muted}>{w.count || ''}</Text>
                      <View style={[styles.bar, { height: Math.max((w.count / maxCount) * 70, 3) }, i === todayIndex && styles.barToday]} />
                      <Text style={[styles.muted, i === todayIndex && styles.dayToday]}>{w.day}</Text>
                    </View>
                  ))}
                </View>
              </View>
            )}

              </>
            )}

            <View style={styles.quickRow}>
              <QuickButton icon="stats-chart-outline" label="View stats" onPress={() => navigation.navigate('BarberStatistics')} />
              <QuickButton icon="star-outline" label="Reviews" onPress={() => navigation.navigate('Reviews')} />
            </View>
          </>
        )}
      </ScrollView>

      <BreakModal visible={breakVisible} onClose={() => setBreakVisible(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: Colors.primary },
  scroll: { flex: 1, backgroundColor: Colors.background },
  content: { padding: 18, paddingBottom: 36 },

  greeting: { color: Colors.text, fontSize: 25, fontWeight: '700', fontFamily: 'serif' },
  date: { color: Colors.textSecondary, fontSize: 13, marginTop: 4 },
  muted: { color: Colors.textSecondary, fontSize: 12 },
  link: { color: Colors.textGold, fontSize: 13, fontWeight: '700' },
  error: { color: '#B33A3A', fontSize: 12, marginVertical: 6 },
  centerText: { textAlign: 'center', marginTop: 4 },
  retry: { minHeight: 44, minWidth: 120, marginTop: 12, paddingHorizontal: 20, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary },
  retryText: { color: Colors.accent, fontSize: 14, fontWeight: '800' },
  stale: { marginTop: 16, minHeight: 44, paddingVertical: 4, justifyContent: 'center' },

  flex: { flex: 1, paddingRight: 12 },
  center: { alignItems: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  count: { color: Colors.textGold, fontSize: 13, fontWeight: '600', marginTop: 6 },

  card: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderRadius: 18, padding: 16 },
  spaced: { marginTop: 22 },
  cardTitle: { color: Colors.text, fontSize: 16, fontWeight: '700', marginBottom: 3 },
  cardBody: { marginTop: 14 },
  hours: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: Colors.surfaceSecondary, borderRadius: 12, padding: 13, marginTop: 14 },
  hoursValue: { color: Colors.text, fontSize: 16, fontWeight: '700', marginTop: 4 },
  bigGold: { color: Colors.textGold, fontSize: 22, fontWeight: '800' },
  legend: { flexDirection: 'row', gap: 16, marginTop: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 9, height: 9, borderRadius: 3 },

  stats: { flexDirection: 'row', gap: 10, marginTop: 16 },
  stat: { flex: 1, alignItems: 'center', backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderRadius: 16, paddingVertical: 14, paddingHorizontal: 8 },
  iconBox: { width: 34, height: 34, borderRadius: 10, backgroundColor: Colors.surfaceSecondary, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  statValue: { color: Colors.text, fontSize: 18, fontWeight: '800', marginBottom: 2 },

  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 28, marginBottom: 12 },
  sectionTitle: { color: Colors.text, fontSize: 17, fontWeight: '700' },

  request: { backgroundColor: Colors.primary, borderRadius: 14, padding: 16, marginTop: 18 },
  requestTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  requestName: { flex: 1, color: Colors.white, fontSize: 18, fontWeight: '700', marginRight: 10 },
  requestTimer: { color: Colors.accent, fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  requestText: { color: Colors.white, opacity: 0.75, fontSize: 13, marginTop: 3 },
  requestBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 },
  requestAmount: { color: Colors.white, fontSize: 17, fontWeight: '700' },
  requestButton: { backgroundColor: Colors.accent, borderRadius: 8, paddingHorizontal: 16, paddingVertical: 11 },
  requestButtonText: { color: Colors.primary, fontSize: 13, fontWeight: '700' },

  slots: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3 },
  slotWrap: { width: '33.333%', padding: 3 },
  slotWrapWide: { width: '100%' },
  slotWide: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, minHeight: 52 },
  slotWideText: { alignItems: 'flex-start' },
  slot: { borderRadius: 8, paddingVertical: 9, alignItems: 'center' },
  slotTime: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  slotLabel: { color: '#FFFFFF', opacity: 0.7, fontSize: 10, marginTop: 2 },

  chart: { flexDirection: 'row', alignItems: 'flex-end', height: 115, marginTop: 14 },
  barCol: { flex: 1, alignItems: 'center' },
  bar: { width: 22, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: Colors.border, marginVertical: 5 },
  barToday: { backgroundColor: Colors.accent },
  dayToday: { color: Colors.textGold, fontWeight: '700' },

  viewAll: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 4, backgroundColor: Colors.accent, borderRadius: 13, paddingVertical: 13, marginTop: 12 },
  viewAllText: { color: Colors.primary, fontSize: 13, fontWeight: '800' },
  quickRow: { flexDirection: 'row', gap: 10, marginTop: 20 },
  quickButton: { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 7, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderRadius: 13, paddingVertical: 14 },
  quickText: { color: Colors.text, fontSize: 13, fontWeight: '700' },

  breakAction: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, backgroundColor: Colors.primary, borderRadius: 12, paddingVertical: 13, marginTop: 16 },
  breakActionText: { color: Colors.accent, fontSize: 13, fontWeight: '800' },
  breakCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: Colors.primary, borderRadius: 14, padding: 16, marginTop: 18 },
  breakCardTitle: { color: Colors.white, fontSize: 15, fontWeight: '700' },
  breakCardText: { color: Colors.white, opacity: 0.75, fontSize: 12, marginTop: 3 },
});