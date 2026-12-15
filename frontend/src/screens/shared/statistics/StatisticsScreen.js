import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../../../constants/Colors';
import useAuthStore from '../../../store/useAuthStore';
import statisticsService, { getErrorMessage } from '../../../services/statisticsService';

const PERIODS = [
  { label: 'Week', value: 'week' },
  { label: 'Month', value: 'month' },
  { label: 'Year', value: 'year' },
];

const money = (value) => `Rs. ${Number(value || 0).toLocaleString('en-PK')}`;

const Metric = ({ icon, label, value }) => (
  <View style={styles.metric}>
    <Ionicons name={icon} size={18} color={Colors.secondary} />
    <Text style={styles.metricValue}>{value}</Text>
    <Text style={styles.metricLabel}>{label}</Text>
  </View>
);

const Empty = ({ text }) => <Text style={styles.emptyText}>{text}</Text>;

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

  const summary = data?.summary;
  const trend = data?.revenueTrend || [];
  const maxRevenue = Math.max(...trend.map((t) => t.revenue || 0), 0);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={22} color={Colors.text} />
        </TouchableOpacity>
        <View>
          <Text style={styles.title}>{isOwnerView ? 'Barber Statistics' : 'Personal Statistics'}</Text>
          {isOwnerView && barberName ? <Text style={styles.subtitle}>{barberName}</Text> : null}
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load(true)}
            tintColor={Colors.secondary}
            colors={[Colors.secondary]}
          />
        }
      >
        <View style={styles.periodRow}>
          {PERIODS.map((p) => {
            const active = p.value === period;
            return (
              <TouchableOpacity
                key={p.value}
                style={[styles.periodButton, active && styles.periodButtonActive]}
                onPress={() => setPeriod(p.value)}
              >
                <Text style={[styles.periodText, active && styles.periodTextActive]}>{p.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {loading ? (
          <View style={styles.state}>
            <ActivityIndicator size="large" color={Colors.secondary} />
          </View>
        ) : error ? (
          <View style={styles.state}>
            <Ionicons name="alert-circle-outline" size={34} color={Colors.error} />
            <Text style={styles.stateText}>{error}</Text>
            <TouchableOpacity style={styles.retryButton} onPress={() => load()}>
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : summary ? (
          <>
            <View style={styles.grid}>
              <Metric icon="cash-outline" label="Earnings" value={money(summary.totalRevenue)} />
              <Metric icon="checkmark-circle-outline" label="Completed" value={summary.completedAppointments} />
              <Metric icon="calendar-outline" label="Total bookings" value={summary.totalAppointments} />
              <Metric icon="hourglass-outline" label="Pending requests" value={summary.pendingRequests} />
              <Metric icon="people-outline" label="Customers" value={summary.uniqueCustomers} />
              <Metric
                icon="star-outline"
                label={`Rating (${data.rating?.count ?? 0})`}
                value={Number(data.rating?.average || 0).toFixed(1)}
              />
              <Metric icon="trending-up-outline" label="Completion rate" value={`${summary.completionRate}%`} />
              <Metric icon="close-circle-outline" label="Cancelled / no-show" value={summary.cancelledAppointments + summary.noShowAppointments} />
            </View>

            <Text style={styles.sectionTitle}>Earnings trend</Text>
            <View style={styles.card}>
              {maxRevenue === 0 ? (
                <Empty text="No completed bookings in this period." />
              ) : (
                <View style={styles.chart}>
                  {trend.map((item) => (
                    <View key={item.label} style={styles.barColumn}>
                      <View style={styles.barTrack}>
                        <View
                          style={[
                            styles.bar,
                            { height: Math.max((item.revenue / maxRevenue) * 110, item.revenue ? 4 : 0) },
                          ]}
                        />
                      </View>
                      <Text style={styles.barLabel}>{item.label}</Text>
                    </View>
                  ))}
                </View>
              )}
            </View>

            <Text style={styles.sectionTitle}>Peak hours</Text>
            <View style={styles.card}>
              {data.peakHours?.length ? (
                data.peakHours.map((h) => (
                  <View key={h.label} style={styles.row}>
                    <Text style={styles.rowName}>{h.label}</Text>
                    <Text style={styles.rowValue}>{h.appointments} bookings</Text>
                  </View>
                ))
              ) : (
                <Empty text="No data yet." />
              )}
            </View>

            <Text style={styles.sectionTitle}>Top services</Text>
            <View style={styles.card}>
              {data.topServices?.length ? (
                data.topServices.map((s) => (
                  <View key={s.name} style={styles.row}>
                    <Text style={styles.rowName}>{s.name}</Text>
                    <Text style={styles.rowValue}>
                      {s.appointments} · {money(s.revenue)}
                    </Text>
                  </View>
                ))
              ) : (
                <Empty text="No data yet." />
              )}
            </View>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.background,
  },
  title: { fontSize: 18, fontWeight: '700', color: Colors.text },
  subtitle: { fontSize: 13, color: Colors.textSecondary, marginTop: 2 },
  content: { padding: 20, paddingBottom: 40 },
  periodRow: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
  },
  periodButton: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center' },
  periodButtonActive: { backgroundColor: Colors.primary },
  periodText: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary },
  periodTextActive: { color: Colors.accent },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metric: {
    width: '48%',
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  metricValue: { fontSize: 18, fontWeight: '700', color: Colors.text, marginTop: 8 },
  metricLabel: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: Colors.text, marginTop: 22, marginBottom: 10 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  chart: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  barColumn: { flex: 1, alignItems: 'center' },
  barTrack: { height: 110, justifyContent: 'flex-end' },
  bar: { width: 16, borderRadius: 6, backgroundColor: Colors.secondary },
  barLabel: { fontSize: 10, color: Colors.textSecondary, marginTop: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8 },
  rowName: { fontSize: 14, color: Colors.text },
  rowValue: { fontSize: 13, color: Colors.textSecondary },
  emptyText: { fontSize: 13, color: Colors.textMuted, textAlign: 'center', paddingVertical: 6 },
  state: { alignItems: 'center', paddingVertical: 50, gap: 10 },
  stateText: { fontSize: 14, color: Colors.textSecondary, textAlign: 'center' },
  retryButton: { backgroundColor: Colors.primary, borderRadius: 10, paddingHorizontal: 18, paddingVertical: 10 },
  retryText: { color: Colors.accent, fontWeight: '700' },
});
