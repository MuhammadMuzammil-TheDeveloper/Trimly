
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRoute } from '@react-navigation/native';

import Colors from '../../../constants/Colors';
import ownerStaffService from '../../../services/ownerStaffService';
import useAuthStore from '../../../store/useAuthStore';

const FILTERS = [
  'ALL',
  'COMPLETED',
  'PENDING',
  'CONFIRMED',
  'CANCELLED',
];

const OwnerBarberBookingsScreen = ({ navigation }) => {
  const route = useRoute();
  const { barberProfileId, barberName } = route.params || {};
  const token = useAuthStore((state) => state.token);

  const [bookings, setBookings] = useState([]);
  const [status, setStatus] = useState('ALL');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const fetchBookings = useCallback(
    async (pageNumber = 1, isRefresh = false, selectedStatus = status) => {
      if (!barberProfileId || !token) {
        setError('Barber or authentication information is missing.');
        setLoading(false);
        setRefreshing(false);
        return;
      }

      try {
        if (isRefresh) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }

        setError('');

        const params = {
          page: pageNumber,
          limit: 10,
        };

        if (selectedStatus !== 'ALL') {
          params.status = selectedStatus;
        }

        const response = await ownerStaffService.getBarberBookings(
          token,
          barberProfileId,
          params
        );

        const result = response?.data || {};

        setBookings(result.bookings || []);
        setPage(result.page || pageNumber);
        setTotalPages(result.totalPages || 1);
      } catch (err) {
        setError(
          err.response?.data?.error?.message ||
            err.response?.data?.message ||
            'Unable to load bookings.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [barberProfileId, token, status]
  );

  useEffect(() => {
    setPage(1);
    fetchBookings(1, false, status);
  }, [fetchBookings, status]);

  const changePage = (nextPage) => {
    if (nextPage < 1 || nextPage > totalPages) return;
    fetchBookings(nextPage, false, status);
  };

  const handleRefresh = () => {
    fetchBookings(1, true, status);
  };

  const formatDate = (date) => {
    if (!date) return 'Date unavailable';

    const parsedDate = new Date(date);

    if (Number.isNaN(parsedDate.getTime())) return 'Date unavailable';

    return parsedDate.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

 
const getStatusName = (value) => {
  if (typeof value === 'string') return value;

  if (value && typeof value === 'object') {
    return value.name || value.status || 'UNKNOWN';
  }

  return 'UNKNOWN';
};

const formatStatus = (value) => {
  const statusName = getStatusName(value);

  return statusName.charAt(0) + statusName.slice(1).toLowerCase();
};

const getStatusColor = (value) => {
  switch (getStatusName(value).toUpperCase()) {
    case 'COMPLETED':
      return Colors.success;
    case 'CONFIRMED':
      return Colors.info;
    case 'PENDING':
      return Colors.warning;
    case 'CANCELLED':
    case 'REJECTED':
      return Colors.error;
    default:
      return Colors.textMuted;
  }
};


  const renderBooking = ({ item }) => {
    const customerName =
      item.customer?.name ||
      item.customerName ||
      item.user?.name ||
      'Customer';

    const serviceNames = Array.isArray(item.services)
      ? item.services
          .map((service) =>
            typeof service === 'string' ? service : service.name
          )
          .filter(Boolean)
          .join(', ')
      : item.service?.name || 'Service details unavailable';

   const bookingStatus = getStatusName(item.status);

    return (
      <View style={styles.bookingCard}>
        <View style={styles.bookingTop}>
          <View style={styles.customerIcon}>
            <Ionicons name="person-outline" size={19} color={Colors.secondary} />
          </View>

          <View style={styles.customerInfo}>
            <Text style={styles.customerName}>{customerName}</Text>
            <Text style={styles.bookingCode}>
              {item.appointmentCode || item.bookingCode || 'Booking'}
            </Text>
          </View>

          <View
            style={[
              styles.statusBadge,
              { backgroundColor: `${getStatusColor(bookingStatus)}18` },
            ]}
          >
            <Text
              style={[
                styles.statusText,
                { color: getStatusColor(bookingStatus) },
              ]}
            >
              {formatStatus(bookingStatus)}
            </Text>
          </View>
        </View>

        <View style={styles.cardDivider} />

        <View style={styles.detailRow}>
          <Ionicons name="cut-outline" size={16} color={Colors.textMuted} />
          <Text style={styles.detailText}>{serviceNames}</Text>
        </View>

        <View style={styles.detailRow}>
          <Ionicons
            name="calendar-outline"
            size={16}
            color={Colors.textMuted}
          />
          <Text style={styles.detailText}>{formatDate(item.date)}</Text>
        </View>

        {(item.startTime || item.time) && (
          <View style={styles.detailRow}>
            <Ionicons name="time-outline" size={16} color={Colors.textMuted} />
            <Text style={styles.detailText}>
              {item.startTime || item.time}
            </Text>
          </View>
        )}

        <View style={styles.cardFooter}>
          <Text style={styles.amountLabel}>Booking total</Text>
          <Text style={styles.amount}>
            {item.totalAmount != null
              ? `Rs. ${Number(item.totalAmount).toLocaleString()}`
              : item.totalPrice != null
                ? `Rs. ${Number(item.totalPrice).toLocaleString()}`
                : '—'}
          </Text>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable style={styles.backButton} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={21} color={Colors.text} />
        </Pressable>

        <View style={styles.headerInfo}>
          <Text style={styles.heading}>Bookings</Text>
          <Text style={styles.subheading}>
            {barberName || 'Barber'} · Booking history
          </Text>
        </View>
      </View>

      <FlatList
        data={bookings}
        keyExtractor={(item, index) => item._id || item.id || String(index)}
        renderItem={renderBooking}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={Colors.secondary}
          />
        }
        ListHeaderComponent={
          <View style={styles.filterSection}>
            <Text style={styles.sectionTitle}>Filter bookings</Text>

            <FlatList
              horizontal
              data={FILTERS}
              keyExtractor={(item) => item}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterList}
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => setStatus(item)}
                  style={[
                    styles.filterChip,
                    status === item && styles.activeFilterChip,
                  ]}
                >
                  <Text
                    style={[
                      styles.filterText,
                      status === item && styles.activeFilterText,
                    ]}
                  >
                    {item === 'ALL'
                      ? 'All'
                      : item.charAt(0) + item.slice(1).toLowerCase()}
                  </Text>
                </Pressable>
              )}
            />
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <View style={styles.centerState}>
              <ActivityIndicator size="large" color={Colors.secondary} />
              <Text style={styles.stateText}>Loading bookings...</Text>
            </View>
          ) : error ? (
            <View style={styles.centerState}>
              <Ionicons
                name="alert-circle-outline"
                size={38}
                color={Colors.error}
              />
              <Text style={styles.errorText}>{error}</Text>
              <Pressable
                style={styles.retryButton}
                onPress={() => fetchBookings(1)}
              >
                <Text style={styles.retryText}>Try Again</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.centerState}>
              <Ionicons
                name="calendar-outline"
                size={42}
                color={Colors.textMuted}
              />
              <Text style={styles.emptyTitle}>No bookings found</Text>
              <Text style={styles.stateText}>
                There are no bookings for this filter.
              </Text>
            </View>
          )
        }
        ListFooterComponent={
          !loading && bookings.length > 0 && totalPages > 1 ? (
            <View style={styles.pagination}>
              <Pressable
                disabled={page <= 1}
                onPress={() => changePage(page - 1)}
                style={[styles.pageButton, page <= 1 && styles.disabledButton]}
              >
                <Ionicons
                  name="chevron-back"
                  size={17}
                  color={page <= 1 ? Colors.textMuted : Colors.text}
                />
              </Pressable>

              <Text style={styles.pageText}>
                Page {page} of {totalPages}
              </Text>

              <Pressable
                disabled={page >= totalPages}
                onPress={() => changePage(page + 1)}
                style={[
                  styles.pageButton,
                  page >= totalPages && styles.disabledButton,
                ]}
              >
                <Ionicons
                  name="chevron-forward"
                  size={17}
                  color={page >= totalPages ? Colors.textMuted : Colors.text}
                />
              </Pressable>
            </View>
          ) : null
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 17,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  headerInfo: {
    flex: 1,
  },
  heading: {
    fontSize: 21,
    fontWeight: '700',
    color: Colors.text,
  },
  subheading: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 3,
  },
  listContent: {
    padding: 20,
    paddingBottom: 35,
    flexGrow: 1,
  },
  filterSection: {
    marginBottom: 18,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 11,
  },
  filterList: {
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  activeFilterChip: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  filterText: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  activeFilterText: {
    color: Colors.white,
  },
  bookingCard: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 15,
    marginBottom: 12,
  },
  bookingTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  customerIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  customerInfo: {
    flex: 1,
  },
  customerName: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text,
  },
  bookingCode: {
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 3,
  },
  statusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 20,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '700',
  },
  cardDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 13,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 9,
  },
  detailText: {
    flex: 1,
    fontSize: 12,
    color: Colors.textSecondary,
  },
  cardFooter: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    marginTop: 5,
    paddingTop: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  amountLabel: {
    fontSize: 11,
    color: Colors.textSecondary,
  },
  amount: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text,
  },
  centerState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 45,
    paddingHorizontal: 20,
  },
  stateText: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 9,
    textAlign: 'center',
  },
  errorText: {
    fontSize: 12,
    color: Colors.error,
    marginTop: 10,
    textAlign: 'center',
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.text,
    marginTop: 12,
  },
  retryButton: {
    marginTop: 15,
    backgroundColor: Colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 9,
  },
  retryText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: '600',
  },
  pagination: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 22,
    paddingVertical: 20,
  },
  pageButton: {
    width: 36,
    height: 36,
    borderRadius: 9,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledButton: {
    opacity: 0.45,
  },
  pageText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.text,
  },
});

export default OwnerBarberBookingsScreen;
