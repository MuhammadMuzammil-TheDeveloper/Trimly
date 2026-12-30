import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { SegmentedTabs } from '../../../components/ui/Controls';
import { EarningsChart, EmptyNote, LedgerRow, ReportSection } from '../../../components/statistics/StatisticsParts';
import useMotionEnabled from '../../../hooks/useMotionEnabled';
import { useTheme, useThemedStyles } from '../../../theme/useTheme';
import { money, periodRange, visits } from '../../../utils/statisticsFormat';
import useAuthStore from '../../../store/useAuthStore';
import statisticsService, { getErrorMessage } from '../../../services/statisticsService';

const PERIODS = [
  { label: 'Week', key: 'week', unit: 'day' },
  { label: 'Month', key: 'month', unit: 'week' },
  { label: 'Year', key: 'year', unit: 'month' },
];

// Where each booking of the period ended up, in the order a barber cares about.
const OUTCOMES = [
  ['Completed', 'completedAppointments'],
  ['Upcoming', 'upcomingAppointments', 'waiting'],
  ['Pending requests', 'pendingRequests', 'waiting'],
  ['Cancelled', 'cancelledAppointments', 'lost'],
  ['No-show', 'noShowAppointments', 'lost'],
  ['Rejected', 'rejectedAppointments', 'lost'],
  ['Expired', 'expiredAppointments', 'lost'],
];

/**
 * Statistics for one barber.
 * Route params:
 *  - barber app:  none
 *  - owner app:   { barberProfileId, branchId, barberName }
 */
export default function StatisticsScreen({ navigation, route }) {
  const { barberProfileId, branchId, barberName } = route?.params || {};
  const isOwnerView = Boolean(barberProfileId);
  const token = useAuthStore((state) => state.token);
  const styles = useThemedStyles(makeStyles);
  const { motion } = useTheme();
  const animate = useMotionEnabled();
  const [fade] = useState(() => new Animated.Value(1));

  const [period, setPeriod] = useState('week');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(
    async (isRefresh = false) => {
      try {
        setError('');
        isRefresh ? setRefreshing(true) : setLoading(true);

        const result = isOwnerView
          ? await statisticsService.getOwnerBarberStatistics(token, barberProfileId, branchId, period)
          : await statisticsService.getBarberStatistics(token, period);

        setData(result);
      } catch (err) {
        setError(getErrorMessage(err, 'Unable to load statistics.'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, period, isOwnerView, barberProfileId, branchId]
  );

  useEffect(() => {
    load();
  }, [load]);

  // A new period's figures fade in, unless the phone asks for less motion.
  useEffect(() => {
    if (!animate || !data) return undefined;
    fade.setValue(0);
    const appear = Animated.timing(fade, { toValue: 1, duration: motion.transition, useNativeDriver: true });
    appear.start();
    return () => { appear.stop(); fade.setValue(1); };
  }, [data, animate, fade, motion.transition]);

  const summary = data?.summary;
  const trend = data?.revenueTrend || [];
  const maxRevenue = Math.max(...trend.map((t) => t.revenue || 0), 0);
  const unit = PERIODS.find((p) => p.key === (data?.period || period))?.unit;
  const best = trend.find((t) => maxRevenue > 0 && t.revenue === maxRevenue);
  const outcomes = OUTCOMES.filter(([, key]) => summary?.[key] > 0);
  const busiest = Math.max(...(data?.peakHours || []).map((h) => h.appointments), 0);

  return (
    <View style={styles.page}>
      <StatusBar barStyle="light-content" backgroundColor={styles.hero.backgroundColor} />
      <SafeAreaView style={styles.hero} edges={['top']}>
        <View style={styles.header}>
          <Pressable style={styles.back} onPress={() => navigation.goBack()} accessibilityRole="button"
            accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={22} color={styles.title.color} />
          </Pressable>
          <View style={styles.titles}>
            <Text style={styles.title} accessibilityRole="header">
              {isOwnerView ? 'Barber Statistics' : 'Personal Statistics'}
            </Text>
            {isOwnerView && barberName ? <Text style={styles.subtitle}>{barberName}</Text> : null}
          </View>
        </View>
        <SegmentedTabs options={PERIODS} value={period} onChange={setPeriod} />
      </SafeAreaView>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load(true)}
            tintColor={styles.accent.color}
            colors={[styles.accent.color]}
          />
        }
      >
        {loading ? (
          <View style={styles.state}>
            <ActivityIndicator size="large" color={styles.accent.color} />
          </View>
        ) : error ? (
          <View style={styles.state}>
            <Ionicons name="alert-circle-outline" size={34} color={styles.error.color} />
            <Text style={styles.stateText}>{error}</Text>
            <Pressable style={styles.retry} onPress={() => load()} accessibilityRole="button">
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : summary ? (
          <Animated.View style={{ opacity: fade }}>
            <View style={styles.total}>
              <Text style={styles.caption}>Earnings, {periodRange(data.from, data.to) || 'this period'}</Text>
              <Text style={styles.amount} numberOfLines={1} adjustsFontSizeToFit>{money(summary.totalRevenue)}</Text>
              <Text style={styles.caption}>
                {summary.completedAppointments > 0
                  ? `${visits(summary.completedAppointments)} completed, ${money(summary.averageBookingValue)} on average`
                  : 'No completed visits yet'}
              </Text>
            </View>

            <ReportSection title="Earnings trend" note={`By ${unit}`}>
              {maxRevenue === 0 ? (
                <EmptyNote text="No completed bookings in this period." />
              ) : (
                <EarningsChart key={`${data.period}-${data.from}`} trend={trend} />
              )}
              {best && (
                <Text style={styles.insight}>Best {unit}: {best.label}, {money(best.revenue)}</Text>
              )}
            </ReportSection>

            <ReportSection title="Bookings" note={`${summary.totalAppointments} in total`}>
              {outcomes.length ? outcomes.map(([label, key, tone], index) => (
                <LedgerRow key={key} label={label} tone={tone} value={summary[key]}
                  share={summary.totalAppointments ? Math.min(summary[key] / summary.totalAppointments, 1) : 0}
                  last={index === outcomes.length - 1} />
              )) : <EmptyNote text="No bookings in this period." />}
            </ReportSection>

            <ReportSection title="Performance">
              <LedgerRow label="Completion rate" value={`${summary.completionRate || 0}%`} />
              <LedgerRow label="Customers served" value={summary.uniqueCustomers || 0} />
              <LedgerRow label="Rating" detail={`All time, ${data.rating?.count ?? 0} reviews`}
                value={data.rating?.count ? `${Number(data.rating.average || 0).toFixed(1)} ★` : 'No reviews'} last />
            </ReportSection>

            <ReportSection title="Peak hours">
              {data.peakHours?.length ? (
                data.peakHours.map((h, index) => (
                  <LedgerRow key={h.label} label={h.label} value={`${h.appointments} bookings`}
                    share={busiest ? h.appointments / busiest : 0} last={index === data.peakHours.length - 1} />
                ))
              ) : (
                <EmptyNote text="No data yet." />
              )}
            </ReportSection>

            <ReportSection title="Top services">
              {data.topServices?.length ? (
                data.topServices.map((service, index) => (
                  <LedgerRow key={service.name} label={service.name} detail={visits(service.appointments)}
                    value={money(service.revenue)} last={index === data.topServices.length - 1} />
                ))
              ) : (
                <EmptyNote text="No data yet." />
              )}
            </ReportSection>
          </Animated.View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function makeStyles({ colors: c, typography: t, spacing: p, radius: r, minTouchSize, luxury: l }) {
  return {
    page: { flex: 1, backgroundColor: l.canvas },
    hero: { ...l.glass, borderWidth: 0, borderBottomLeftRadius: 24, borderBottomRightRadius: 24,
      paddingHorizontal: p.lg, paddingBottom: p.lg },
    header: { flexDirection: 'row', alignItems: 'center', gap: p.sm, minHeight: 56, marginBottom: p.sm },
    back: { width: minTouchSize, height: minTouchSize, marginLeft: -p.md, alignItems: 'center',
      justifyContent: 'center' },
    titles: { flex: 1 },
    title: { ...t.subheading, fontSize: 17, color: c.onChrome },
    subtitle: { ...t.caption, color: c.onChromeMuted },

    content: { paddingHorizontal: p.lg, paddingBottom: p.xxl },
    total: { paddingTop: p.xl, alignItems: 'center', gap: p.xs },
    caption: { ...t.caption, color: c.onCardMuted, textAlign: 'center' },
    amount: { ...t.title, fontSize: 32, color: c.onCard, fontVariant: ['tabular-nums'] },
    insight: { ...t.caption, color: c.goldOnCard, fontWeight: '700', paddingVertical: p.md,
      borderTopWidth: 1, borderColor: c.cardDivider },

    accent: { color: c.goldOnCard },
    error: { color: c.onError },
    state: { alignItems: 'center', paddingVertical: 60, gap: p.md },
    stateText: { ...t.caption, color: c.onCardMuted, textAlign: 'center' },
    retry: { minHeight: minTouchSize, justifyContent: 'center', paddingHorizontal: p.xl, borderRadius: r.pill,
      backgroundColor: c.action },
    retryText: { ...t.label, fontSize: 14, color: c.onAction },
  };
}
