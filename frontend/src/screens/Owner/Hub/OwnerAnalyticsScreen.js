
import React from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../../constants/Colors';

const formatCurrency = (value) => {
  if (value === null || value === undefined) return '—';

  return `Rs. ${Number(value).toLocaleString('en-PK')}`;
};

const EmptySection = ({ message }) => (
  <View style={styles.emptySection}>
    <Text style={styles.emptyText}>{message}</Text>
  </View>
);

const MetricCard = ({ label, value, icon }) => (
  <View style={styles.metricCard}>
    <View style={styles.metricIcon}>
      <Ionicons name={icon} size={19} color={Colors.secondary} />
    </View>
    <Text style={styles.metricValue}>{value ?? '—'}</Text>
    <Text style={styles.metricLabel}>{label}</Text>
  </View>
);

const OwnerAnalyticsScreen = ({
  analytics = null,
  loading = false,
  error = null,
  onBack,
  onRetry,
  onPeriodChange,
  selectedPeriod = 'week',
}) => {
  const revenueTrend = analytics?.revenueTrend ?? [];
  const peakHours = analytics?.peakHours ?? [];
  const topBarbers = analytics?.topBarbers ?? [];

  const maxRevenue = Math.max(
    ...revenueTrend.map((item) => Number(item.revenue) || 0),
    0
  );

  const hasData =
    analytics &&
    (revenueTrend.length > 0 ||
      peakHours.length > 0 ||
      topBarbers.length > 0 ||
      analytics.totalRevenue !== undefined);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.backButton}>
          <Ionicons name="arrow-back" size={22} color={Colors.text} />
        </TouchableOpacity>

        <View style={styles.headerText}>
          <Text style={styles.title}>Analytics</Text>
          <Text style={styles.subtitle}>Your salon performance</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.periodRow}>
          {[
            { label: 'Week', value: 'week' },
            { label: 'Month', value: 'month' },
            { label: 'Year', value: 'year' },
          ].map((period) => {
            const active = selectedPeriod === period.value;

            return (
              <TouchableOpacity
                key={period.value}
                onPress={() => onPeriodChange?.(period.value)}
                style={[
                  styles.periodButton,
                  active && styles.activePeriodButton,
                ]}
              >
                <Text
                  style={[
                    styles.periodText,
                    active && styles.activePeriodText,
                  ]}
                >
                  {period.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {loading ? (
          <View style={styles.stateContainer}>
            <ActivityIndicator size="large" color={Colors.secondary} />
            <Text style={styles.stateText}>Loading analytics...</Text>
          </View>
        ) : error ? (
          <View style={styles.stateContainer}>
            <Ionicons
              name="alert-circle-outline"
              size={34}
              color={Colors.error}
            />
            <Text style={styles.stateTitle}>Couldn't load analytics</Text>
            <Text style={styles.stateText}>{error}</Text>
            <TouchableOpacity style={styles.retryButton} onPress={onRetry}>
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : !hasData ? (
          <View style={styles.stateContainer}>
            <Ionicons
              name="analytics-outline"
              size={38}
              color={Colors.textMuted}
            />
            <Text style={styles.stateTitle}>No analytics available</Text>
            <Text style={styles.stateText}>
              Performance data will appear here once it is available.
            </Text>
          </View>
        ) : (
          <>
            <Text style={styles.sectionTitle}>Performance overview</Text>

            <View style={styles.metricsGrid}>
              <MetricCard
                label="Total Revenue"
                value={formatCurrency(analytics?.totalRevenue)}
                icon="cash-outline"
              />
              <MetricCard
                label="Appointments"
                value={analytics?.totalAppointments}
                icon="calendar-outline"
              />
              <MetricCard
                label="Completed"
                value={analytics?.completedAppointments}
                icon="checkmark-circle-outline"
              />
              <MetricCard
                label="Average Rating"
                value={
                  analytics?.averageRating !== undefined
                    ? `${analytics.averageRating} / 5`
                    : '—'
                }
                icon="star-outline"
              />
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Revenue trend</Text>

              {revenueTrend.length === 0 ? (
                <EmptySection message="No revenue trend data available." />
              ) : (
                <View style={styles.chart}>
                  {revenueTrend.map((item, index) => {
                    const revenue = Number(item.revenue) || 0;
                    const barHeight =
                      maxRevenue > 0 ? (revenue / maxRevenue) * 130 : 0;

                    return (
                      <View key={item.label ?? index} style={styles.barColumn}>
                        <Text style={styles.barValue}>
                          {formatCurrency(revenue)}
                        </Text>
                        <View style={styles.barTrack}>
                          <View
                            style={[
                              styles.bar,
                              { height: Math.max(barHeight, 3) },
                            ]}
                          />
                        </View>
                        <Text style={styles.barLabel}>
                          {item.label ?? '—'}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Peak hours</Text>

              {peakHours.length === 0 ? (
                <EmptySection message="No peak-hour data available." />
              ) : (
                peakHours.map((item, index) => (
                  <View key={item.label ?? index} style={styles.listRow}>
                    <View style={styles.listIcon}>
                      <Ionicons
                        name="time-outline"
                        size={18}
                        color={Colors.secondary}
                      />
                    </View>
                    <Text style={styles.listName}>
                      {item.label ?? '—'}
                    </Text>
                    <Text style={styles.listValue}>
                      {item.appointments ?? '—'} appointments
                    </Text>
                  </View>
                ))
              )}
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Top performing barbers</Text>

              {topBarbers.length === 0 ? (
                <EmptySection message="No barber performance data available." />
              ) : (
                topBarbers.map((barber, index) => (
                  <View
                    key={barber.id ?? barber._id ?? index}
                    style={styles.listRow}
                  >
                    <View style={styles.rank}>
                      <Text style={styles.rankText}>{index + 1}</Text>
                    </View>

                    <View style={styles.barberInfo}>
                      <Text style={styles.listName}>
                        {barber.name ?? 'Unnamed barber'}
                      </Text>
                      <Text style={styles.barberSubtext}>
                        {barber.appointments ?? '—'} appointments
                      </Text>
                    </View>

                    <Text style={styles.listValue}>
                      {formatCurrency(barber.revenue)}
                    </Text>
                  </View>
                ))
              )}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

export default OwnerAnalyticsScreen;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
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
  headerText: {
    marginLeft: 12,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: Colors.text,
  },
  subtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 3,
  },
  content: {
    padding: 20,
    paddingBottom: 40,
  },
  periodRow: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: 12,
    padding: 4,
    marginBottom: 24,
  },
  periodButton: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 9,
  },
  activePeriodButton: {
    backgroundColor: Colors.primary,
  },
  periodText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  activePeriodText: {
    color: Colors.textLight,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 14,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 24,
  },
  metricCard: {
    width: '48%',
    backgroundColor: Colors.surface,
    borderRadius: 15,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  metricIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  metricValue: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.text,
  },
  metricLabel: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 5,
  },
  section: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  chart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    minHeight: 190,
    paddingTop: 10,
  },
  barColumn: {
    flex: 1,
    alignItems: 'center',
    marginHorizontal: 3,
  },
  barValue: {
    fontSize: 9,
    color: Colors.textSecondary,
    marginBottom: 7,
  },
  barTrack: {
    height: 135,
    width: '65%',
    justifyContent: 'flex-end',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: 7,
    overflow: 'hidden',
  },
  bar: {
    width: '100%',
    backgroundColor: Colors.secondary,
    borderRadius: 7,
  },
  barLabel: {
    fontSize: 10,
    color: Colors.textSecondary,
    marginTop: 8,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  listIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  listName: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: Colors.text,
  },
  listValue: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  rank: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  rankText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.secondary,
  },
  barberInfo: {
    flex: 1,
  },
  barberSubtext: {
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 4,
  },
  emptySection: {
    paddingVertical: 20,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 12,
    color: Colors.textMuted,
  },
  stateContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 70,
    paddingHorizontal: 25,
  },
  stateTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
    marginTop: 14,
    textAlign: 'center',
  },
  stateText: {
    fontSize: 13,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 19,
  },
  retryButton: {
    marginTop: 18,
    backgroundColor: Colors.primary,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 10,
  },
  retryText: {
    color: Colors.textLight,
    fontWeight: '600',
    fontSize: 13,
  },
});
