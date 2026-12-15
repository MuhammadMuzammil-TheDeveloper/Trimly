
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  useFocusEffect,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import Colors from '../../../constants/Colors';
import useAuthStore from '../../../store/useAuthStore';
import ownerStaffService from '../../../services/ownerStaffService';

const formatDay = (day) => {
  if (!day) return 'Day';
  return day.charAt(0) + day.slice(1).toLowerCase();
};

const formatDate = (date) => {
  if (!date) return '—';

  const parsed = new Date(date);

  if (Number.isNaN(parsed.getTime())) return '—';

  return parsed.toLocaleDateString('en', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

const OwnerBarberDetailsScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();

  const token = useAuthStore((state) => state.token);

  const {
    barberProfileId,
    barber: initialBarber,
  } = route.params || {};

  const [barber, setBarber] = useState(initialBarber || null);
  const [schedule, setSchedule] = useState([]);
  const [history, setHistory] = useState([]);
  const [branch, setBranch] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const fetchDetails = useCallback(async (isRefresh = false) => {
    if (!token || !barberProfileId) {
      setError('Barber information is unavailable.');
      setLoading(false);
      return;
    }

    try {
      setError('');

      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      const [detailsResponse, scheduleResponse] = await Promise.all([
        ownerStaffService.getBarberDetails(token, barberProfileId),
        ownerStaffService.getBarberSchedule(token, barberProfileId),
      ]);

      const details = detailsResponse?.data || {};
      const scheduleData = scheduleResponse?.data;

      setBarber(details);
      setBranch(details.branch || details.branchId || null);
      setHistory(
        Array.isArray(details.history)
          ? details.history
          : Array.isArray(details.employmentHistory)
            ? details.employmentHistory
            : []
      );

      const scheduleList = Array.isArray(scheduleData)
        ? scheduleData
        : scheduleData?.schedule || [];

      setSchedule(Array.isArray(scheduleList) ? scheduleList : []);
    } catch (err) {
      setError(
        err?.response?.data?.error?.message ||
        err?.response?.data?.message ||
        'Unable to load barber details.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token, barberProfileId]);

 useFocusEffect(
  useCallback(() => {
    fetchDetails();
  }, [fetchDetails])
);

  const name = barber?.name || initialBarber?.name || 'Barber';
  const phone = barber?.phone || initialBarber?.phone;
  const email = barber?.email || initialBarber?.email;
  const stats = barber?.stats || initialBarber?.stats || {};

  const renderSectionTitle = (title, action, onPress) => (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {action ? (
        <Pressable onPress={onPress}>
          <Text style={styles.sectionAction}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );

  if (loading) {
    return (
      <View style={styles.centerState}>
        <ActivityIndicator size="large" color={Colors.secondary} />
        <Text style={styles.stateText}>Loading barber details...</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => fetchDetails(true)}
          tintColor={Colors.secondary}
        />
      }
    >
      <View style={styles.topBar}>
        <Pressable
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="arrow-back" size={21} color={Colors.text} />
        </Pressable>

        <Text style={styles.topBarTitle}>Barber Details</Text>

        <View style={styles.backButton} />
      </View>

      {error ? (
        <View style={styles.errorCard}>
          <Ionicons
            name="alert-circle-outline"
            size={20}
            color={Colors.error}
          />
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => fetchDetails()}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.profileCard}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>
            {name.charAt(0).toUpperCase()}
          </Text>
        </View>

        <Text style={styles.name}>{name}</Text>

        <Text style={styles.contact}>
          {phone || email || 'Contact information unavailable'}
        </Text>

        <View style={styles.statusBadge}>
          <View
            style={[
              styles.statusDot,
              {
                backgroundColor: barber?.isAvailable
                  ? Colors.success
                  : Colors.textMuted,
              },
            ]}
          />
          <Text style={styles.statusText}>
            {barber?.isAvailable ? 'Available' : 'Unavailable'}
          </Text>
        </View>
      </View>

      {renderSectionTitle('Performance', 'View statistics', () =>
        navigation.navigate('OwnerBarberStatistics', {
          barberProfileId,
          branchId: branch?._id || branch,
          barberName: name,
        })
      )}

      <View style={styles.statsCard}>
        <View style={styles.statItem}>
          <Text style={styles.statValue}>
            {stats.completedBookings ?? barber?.completedBookings ?? 0}
          </Text>
          <Text style={styles.statLabel}>Completed</Text>
        </View>

        <View style={styles.statDivider} />

        <View style={styles.statItem}>
          <Text style={styles.statValue}>
            {Number(barber?.avgRating || 0).toFixed(1)}
          </Text>
          <Text style={styles.statLabel}>Rating</Text>
        </View>

        <View style={styles.statDivider} />

        <View style={styles.statItem}>
          <Text style={styles.statValue}>
            {barber?.ratingCount || 0}
          </Text>
          <Text style={styles.statLabel}>Reviews</Text>
        </View>
      </View>

      {renderSectionTitle(
        'Contact Information'
      )}

      <View style={styles.infoCard}>
        <InfoRow icon="call-outline" label="Phone" value={phone} />
        <InfoRow icon="mail-outline" label="Email" value={email} />
      </View>

      {renderSectionTitle('Work Schedule', 'Manage Schedule', () =>
        navigation.navigate('OwnerBarberSchedule', {
          barberProfileId,
          barberName: name,
        })
      )}

      <View style={styles.infoCard}>
        {schedule.length > 0 ? (
          schedule.map((item, index) => (
            <View key={item._id || item.dayOfWeek || index} style={styles.scheduleRow}>
              <Text style={styles.scheduleDay}>
                {formatDay(item.dayOfWeek)}
              </Text>

              <Text style={styles.scheduleTime}>
                {item.isWorkingDay
                  ? `${item.startTime || '—'} – ${item.endTime || '—'}`
                  : 'Day off'}
              </Text>
            </View>
          ))
        ) : (
          <Text style={styles.emptyText}>
            No schedule information available.
          </Text>
        )}
      </View>

      {renderSectionTitle('Salon Branch')}

      <View style={styles.infoCard}>
        <InfoRow
          icon="business-outline"
          label="Branch"
          value={
            typeof branch === 'string'
              ? branch
              : branch?.name || branch?.branchName
          }
        />
        <InfoRow
          icon="location-outline"
          label="Address"
          value={branch?.address}
        />
      </View>

      {renderSectionTitle('Employment History')}

      <View style={styles.infoCard}>
        {history.length > 0 ? (
          history.map((item, index) => (
            <View key={item._id || index} style={styles.historyItem}>
              <View style={styles.historyIcon}>
                <Ionicons
                  name="briefcase-outline"
                  size={17}
                  color={Colors.secondary}
                />
              </View>

              <View style={styles.historyContent}>
                <Text style={styles.historyTitle}>
                  {item.branchName || item.branch?.name || 'Salon Branch'}
                </Text>
                <Text style={styles.historyDate}>
                  {formatDate(item.joinedAt || item.startDate)}
                  {' – '}
                  {item.leftAt || item.endDate
                    ? formatDate(item.leftAt || item.endDate)
                    : 'Present'}
                </Text>
              </View>
            </View>
          ))
        ) : (
          <Text style={styles.emptyText}>
            No employment history available.
          </Text>
        )}
      </View>

      <Pressable
        style={styles.bookingsButton}
        onPress={() =>
          navigation.navigate('OwnerBarberBookings', {
            barberProfileId,
            barberName: name,
          })
        }
      >
        <Ionicons name="calendar-outline" size={19} color={Colors.white} />
        <Text style={styles.bookingsButtonText}>View Barber Bookings</Text>
        <Ionicons name="chevron-forward" size={18} color={Colors.white} />
      </Pressable>
    </ScrollView>
  );
};

const InfoRow = ({ icon, label, value }) => (
  <View style={styles.infoRow}>
    <Ionicons name={icon} size={18} color={Colors.textSecondary} />
    <View style={styles.infoContent}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value || 'Not available'}</Text>
    </View>
  </View>
);

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    padding: 20,
    paddingBottom: 35,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.background,
  },
  stateText: {
    color: Colors.textSecondary,
    marginTop: 12,
    fontSize: 13,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 22,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.text,
  },
  profileCard: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 22,
    alignItems: 'center',
  },
  avatar: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  avatarText: {
    fontSize: 29,
    fontWeight: '700',
    color: Colors.primary,
  },
  name: {
    fontSize: 21,
    fontWeight: '700',
    color: Colors.text,
  },
  contact: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 5,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.background,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    marginTop: 13,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  statsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 14,
    paddingVertical: 17,
    marginTop: 14,
    marginBottom: 25,
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.text,
  },
  statLabel: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 4,
  },
  statDivider: {
    width: 1,
    height: 34,
    backgroundColor: Colors.border,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 11,
    marginTop: 5,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
  },
  sectionAction: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.secondary,
  },
  infoCard: {
    backgroundColor: Colors.surface,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 15,
    paddingVertical: 5,
    marginBottom: 23,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  infoContent: {
    flex: 1,
  },
  infoLabel: {
    fontSize: 11,
    color: Colors.textSecondary,
  },
  infoValue: {
    fontSize: 13,
    color: Colors.text,
    fontWeight: '600',
    marginTop: 3,
  },
  scheduleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  scheduleDay: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.text,
  },
  scheduleTime: {
    fontSize: 12,
    color: Colors.textSecondary,
  },
  emptyText: {
    fontSize: 12,
    color: Colors.textMuted,
    paddingVertical: 15,
  },
  historyItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  historyIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyContent: {
    flex: 1,
  },
  historyTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.text,
  },
  historyDate: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 4,
  },
  bookingsButton: {
    backgroundColor: Colors.primary,
    borderRadius: 11,
    paddingHorizontal: 16,
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  bookingsButtonText: {
    color: Colors.white,
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
    marginLeft: 10,
  },
  errorCard: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    padding: 13,
    marginBottom: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: Colors.error,
  },
  retryText: {
    fontSize: 12,
    color: Colors.secondary,
    fontWeight: '700',
  },
});

export default OwnerBarberDetailsScreen;
