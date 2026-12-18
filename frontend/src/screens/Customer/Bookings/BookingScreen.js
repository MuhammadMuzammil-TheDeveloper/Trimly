
import React, { useCallback, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Modal,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import useReviewStore from '../../../store/useReviewStore';
import Colors from '../../../constants/Colors';
import useAuthStore from '../../../store/useAuthStore';
import bookingService from '../../../services/bookingService';
import { useFocusEffect, useNavigation } from '@react-navigation/native';

import { accountId } from '../../../utils/noticeRoute';
import { getBarberSocket } from '../../../services/barberSocket';
import { paymentOpen } from '../../../services/appointmentActions';

const BookingsScreen = () => {
  const token = useAuthStore((state) => state.token);

  const account = useAuthStore(state => accountId(state.user));
  const sequence = useRef(0);
  const [activeTab, setActiveTab] = useState('upcoming');
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshingBookingId, setRefreshingBookingId] = useState(null);
  const [error, setError] = useState('');
  const navigation = useNavigation();
  const submitReview = useReviewStore(
    (state) => state.submitReview
  );

  const submittingReview = useReviewStore(
    (state) => state.submitting
  );

  const [reviewModalVisible, setReviewModalVisible] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewedBookingIds, setReviewedBookingIds] = useState([]);

  // FETCH BOOKINGS
  const fetchBookings = useCallback(async (isRefresh = false) => {
    const reading = ++sequence.current;
    const current = () => sequence.current === reading && accountId(useAuthStore.getState().user) === account;
    if (!token) {
      setBookings([]);
      setError('Please sign in to view your bookings.');
      setLoading(false);
      setRefreshing(false);
      return;
    }

    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const response =
        activeTab === 'upcoming'
          ? await bookingService.getUpcomingBookings(token)
          : await bookingService.getPastBookings(token);

      const bookingList = Array.isArray(response)
        ? response
        : Array.isArray(response?.bookings)
          ? response.bookings
          : Array.isArray(response?.data?.bookings)
            ? response.data.bookings
            : [];

      if (!current()) return;
      setBookings(bookingList);
      setError('');
    } catch (err) {
      if (!current()) return;
      setError(
        err.response?.data?.message ||
        'Unable to load your bookings. Please try again.'
      );
    } finally {
      if (current()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [account, activeTab, token]);

  useFocusEffect(
    useCallback(() => {
      fetchBookings();
      const socket = getBarberSocket();
      let timer;
      const refresh = () => {
        clearTimeout(timer);
        timer = setTimeout(() => fetchBookings(true), 150);
      };
      const onNotice = event => {
        if (event?.success === true && event.data?.userId === account && event.data?.bookingId) refresh();
      };
      socket?.on('new_notification', onNotice);
      socket?.on('booking:status-changed', refresh);
      return () => {
        sequence.current++;
        clearTimeout(timer);
        socket?.off('new_notification', onNotice);
        socket?.off('booking:status-changed', refresh);
      };
    }, [fetchBookings, account])
  );

  // REFRESH BOOKING STATUS
  const refreshBookingStatus = async (booking) => {
    const bookingId = booking._id || booking.bookingId;

    if (!bookingId || !token) {
      return;
    }

    const reading = sequence.current;
    setRefreshingBookingId(bookingId);

    try {
      const response = await bookingService.getBookingStatus(
        bookingId,
        token
      );

      const statusData =
        response?.data?.data ||
        response?.data ||
        response;

      if (reading !== sequence.current || accountId(useAuthStore.getState().user) !== account) return;
      if (!statusData?.status || statusData.bookingId !== bookingId) {
        throw new Error('The booking status could not be retrieved.');
      }
      await fetchBookings(true);
    } catch (err) {
      Alert.alert(
        'Unable to refresh status',
        err.response?.data?.message ||
        err.message ||
        'Please try again.'
      );
    } finally {
      setRefreshingBookingId(null);
    }
  };

  // FORMAT DATE
  const formatDate = (date) => {
    if (!date) return 'Date unavailable';

    const datePart = String(date).slice(0, 10);
    const parsedDate = new Date(`${datePart}T00:00:00.000Z`);

    if (Number.isNaN(parsedDate.getTime())) {
      return 'Date unavailable';
    }

    return new Intl.DateTimeFormat('en-PK', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(parsedDate);
  };

  // FORMAT TIME
  const formatTime = (time) => {
    if (!time) return '';

    const [hour, minute] = time.split(':').map(Number);

    if (
      !Number.isInteger(hour) ||
      !Number.isInteger(minute) ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59
    ) {
      return '';
    }

    const period = hour >= 12 ? 'PM' : 'AM';
    const formattedHour = hour % 12 || 12;

    return `${formattedHour}:${String(minute).padStart(2, '0')} ${period}`;
  };

  // STATUS STYLE
  const getStatusStyle = (status) => {
    const normalized = String(status || '').toUpperCase();

    if (['CONFIRMED', 'IN_PROGRESS'].includes(normalized)) {
      return {
        backgroundColor: '#E6F1E9',
        color: '#34734A',
      };
    }

    if (normalized === 'COMPLETED') {
      return {
        backgroundColor: '#E8EAF0',
        color: '#515B72',
      };
    }

    if (normalized === 'EXPIRED') {
      return {
        backgroundColor: '#EAE9E6',
        color: '#77746E',
      };
    }

    if (
      normalized.includes('CANCELLED') ||
      ['REJECTED', 'NO_SHOW'].includes(normalized)
    ) {
      return {
        backgroundColor: '#F8E8E6',
        color: '#B64B43',
      };
    }

    return {
      backgroundColor: '#F5EEDF',
      color: '#A47A35',
    };
  };

  // OPEN REVIEW MODAL
  const handleWriteReview = (booking) => {
    setSelectedBooking(booking);
    setReviewRating(5);
    setReviewComment('');
    setReviewModalVisible(true);
  };

  // SUBMIT REVIEW
  const handleSubmitReview = async () => {
    const bookingId =
      selectedBooking?._id || selectedBooking?.bookingId;

    if (!bookingId || !token) {
      Alert.alert('Error', 'Unable to identify this booking.');
      return;
    }

    try {
      await submitReview(
        {
          bookingId,
          rating: reviewRating,
          comment: reviewComment.trim(),
        },
        token
      );

      setReviewedBookingIds((current) =>
        current.includes(bookingId)
          ? current
          : [...current, bookingId]
      );

      setReviewModalVisible(false);
      setSelectedBooking(null);

      Alert.alert('Success', 'Your review has been submitted.');
    } catch (err) {
      const message =
        err.response?.data?.message ||
        err.message ||
        'Unable to submit your review. Please try again.';

      if (err.response?.status === 409) {
        setReviewedBookingIds((current) =>
          current.includes(bookingId)
            ? current
            : [...current, bookingId]
        );
      }

      Alert.alert('Review', message);
    }
  };

  // RENDER INDIVIDUAL BOOKING CARD
  const renderBookingCard = (booking) => {
    const salon =
      booking.branchId && typeof booking.branchId === 'object'
        ? booking.branchId
        : booking.salonId && typeof booking.salonId === 'object'
          ? booking.salonId
          : booking.salon || {};

    const barber =
      booking.barberId && typeof booking.barberId === 'object'
        ? booking.barberId
        : booking.barber || {};

    const status = String(
      booking.status || booking.statusId?.name || 'PENDING'
    ).toUpperCase();

    const statusStyle = getStatusStyle(status);
    const isExpired = status === 'EXPIRED';

    const services = Array.isArray(booking.services)
      ? booking.services
      : [];

    const bookingDate = booking.bookingDate || booking.date;
    const bookingId = booking._id || booking.bookingId;

    const canWriteReview =
      activeTab === 'past' &&
      status === 'COMPLETED' &&
      !reviewedBookingIds.includes(bookingId);

    const barberName =
      barber.name ||
      barber.fullName ||
      barber.userId?.name ||
      booking.barberName ||
      'Barber';

    const canRefreshStatus =
      activeTab === 'upcoming' &&
      ['PENDING', 'PENDING_BARBER', 'PENDING_BARBER_APPROVAL', 'PENDING_CUSTOMER_RESCHEDULE', 'PENDING_CUSTOMER', 'ACCEPTED'].includes(status);

    const isRefreshingThisBooking =
      refreshingBookingId === bookingId;

    return (
      <View
        key={bookingId}
        style={[
          styles.bookingCard,
          isExpired && styles.expiredBookingCard,
        ]}
      >
        {/* CARD TOP */}
        <View style={styles.cardTop}>
          <View style={styles.salonInfo}>
            <View
              style={[
                styles.salonIcon,
                isExpired && styles.expiredSalonIcon,
              ]}
            >
              <Ionicons
                name="storefront-outline"
                size={21}
                color={Colors.secondary}
              />
            </View>

            <View style={styles.salonText}>
              <Text
                style={[
                  styles.salonName,
                  isExpired && styles.expiredText,
                ]}
                numberOfLines={1}
              >
                {salon.name || booking.salonName || 'Salon'}
              </Text>

              <Text style={styles.salonAddress} numberOfLines={1}>
                {salon.address || salon.location || booking.salonAddress || ''}
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.statusBadge,
              { backgroundColor: statusStyle.backgroundColor },
            ]}
          >
            <Text
              style={[
                styles.statusText,
                { color: statusStyle.color },
              ]}
            >
              {status.replace(/_/g, ' ')}
            </Text>
          </View>
        </View>

        {/* REFRESH STATUS */}
        {canRefreshStatus && (
          <TouchableOpacity
            style={styles.statusRefreshButton}
            onPress={() => refreshBookingStatus(booking)}
            disabled={isRefreshingThisBooking}
          >
            {isRefreshingThisBooking ? (
              <ActivityIndicator
                size="small"
                color={Colors.secondary}
              />
            ) : (
              <Ionicons
                name="refresh-outline"
                size={14}
                color={Colors.secondary}
              />
            )}

            <Text style={styles.statusRefreshText}>
              Refresh booking status
            </Text>
          </TouchableOpacity>
        )}
        {activeTab === 'upcoming' && status === 'PENDING_BARBER' && (
          <Text style={styles.statusRefreshText}>
            Waiting for barber to accept your booking.
          </Text>
        )}
        {/* EXPIRED NOTICE */}
        {isExpired && (
          <View style={styles.expiredNotice}>
            <Ionicons
              name="alert-circle-outline"
              size={18}
              color="#77746E"
            />

            <View style={styles.expiredNoticeContent}>
              <Text style={styles.expiredNoticeTitle}>
                Booking expired
              </Text>

              <Text style={styles.expiredNoticeText}>
                This appointment is no longer active.
              </Text>
            </View>
          </View>
        )}

        <View style={styles.cardDivider} />

        {/* DATE */}
        <View style={styles.detailRow}>
          <Ionicons
            name="calendar-outline"
            size={17}
            color={Colors.secondary}
          />
          <Text
            style={[
              styles.detailText,
              isExpired && styles.expiredDetailText,
            ]}
          >
            {formatDate(bookingDate)}
          </Text>
        </View>

        {/* TIME */}
        <View style={styles.detailRow}>
          <Ionicons
            name="time-outline"
            size={17}
            color={Colors.secondary}
          />
          <Text
            style={[
              styles.detailText,
              isExpired && styles.expiredDetailText,
            ]}
          >
            {formatTime(booking.startTime)}
            {booking.endTime ? ` - ${formatTime(booking.endTime)}` : ''}
          </Text>
        </View>

        {/* BARBER */}
        <View style={styles.detailRow}>
          <Ionicons
            name="person-outline"
            size={17}
            color={Colors.secondary}
          />
          <Text
            style={[
              styles.detailText,
              isExpired && styles.expiredDetailText,
            ]}
          >
            {barberName}
          </Text>
        </View>

        {/* SERVICES */}
        <View
          style={[
            styles.servicesSection,
            isExpired && styles.expiredServicesSection,
          ]}
        >
          <Text style={styles.sectionLabel}>BOOKED SERVICES</Text>

          {services.map((service, index) => (
            <View
              key={service._id || service.serviceId || index}
              style={styles.serviceRow}
            >
              <Text
                style={[
                  styles.serviceName,
                  isExpired && styles.expiredDetailText,
                ]}
              >
                {service.name || service.serviceName || 'Service'}
              </Text>

              <Text
                style={[
                  styles.servicePrice,
                  isExpired && styles.expiredDetailText,
                ]}
              >
                Rs. {service.price ?? 0}
              </Text>
            </View>
          ))}
        </View>

        <View style={styles.cardDivider} />

        {/* CARD FOOTER */}
        <View style={styles.cardFooter}>
          <View>
            <Text style={styles.totalLabel}>TOTAL AMOUNT</Text>

            <Text
              style={[
                styles.totalAmount,
                isExpired && styles.expiredText,
              ]}
            >
              Rs. {booking.totalAmount ?? 0}
            </Text>
          </View>

          {status === 'CONFIRMED' && booking.appointmentCode ? (
            <View>
              <Text style={styles.totalLabel}>APPOINTMENT CODE</Text>
              <Text style={styles.appointmentCode}>
                {booking.appointmentCode}
              </Text>
            </View>
          ) : null}
        </View>
        {/* MESSAGE BARBER BUTTON */}
        {activeTab === 'upcoming' && status === 'CONFIRMED' && (
          <TouchableOpacity
            style={[styles.reviewButton, { marginTop: 12 }]}
            onPress={() =>
              navigation.navigate('Inbox', {
                screen: 'ChatScreen',
                params: { bookingId },
                initial: false,
              })
            }
          >
            <Ionicons
              name="chatbubble-ellipses-outline"
              size={17}
              color={Colors.background}
            />

            <Text style={styles.reviewButtonText}>
              Message Barber
            </Text>
          </TouchableOpacity>
        )}
        {activeTab === 'upcoming' && status === 'PENDING_CUSTOMER_RESCHEDULE' && (
          <TouchableOpacity style={styles.statusRefreshButton} onPress={() =>
            navigation.navigate('Notifications', { appointment: { bookingId, account } })}>
            <Text style={styles.statusRefreshText}>Review new time</Text>
          </TouchableOpacity>
        )}
        {/* PAYMENT BUTTON */}
        {activeTab === 'upcoming' && paymentOpen(booking) && (
          <TouchableOpacity
            style={styles.paymentButton}
            onPress={() =>
              navigation.navigate('Payment', {
                booking, account,
              })
            }
          >
            <Ionicons
              name="card-outline"
              size={17}
              color={Colors.background}
            />

            <Text style={styles.paymentButtonText}>
              Pay Deposit - Rs. {booking.depositAmount ?? 0}
            </Text>
          </TouchableOpacity>
        )}
        {/* REVIEW BUTTON */}
        {activeTab === 'past' && status === 'COMPLETED' && (
          <View style={styles.reviewSection}>
            {/* Read-only chat history */}
            <TouchableOpacity
              style={[styles.reviewButton, { marginBottom: 10 }]}
              onPress={() =>
                navigation.navigate('Inbox', {
                  screen: 'ChatScreen',
                  params: { bookingId },
                  initial: false,
                })
              }
            >
              <Ionicons
                name="chatbubbles-outline"
                size={17}
                color={Colors.background}
              />

              <Text style={styles.reviewButtonText}>
                View Chat
              </Text>
            </TouchableOpacity>

            {canWriteReview ? (
              <TouchableOpacity
                style={styles.reviewButton}
                onPress={() => handleWriteReview(booking)}
              >
                <Ionicons
                  name="star-outline"
                  size={17}
                  color={Colors.background}
                />

                <Text style={styles.reviewButtonText}>
                  Write Review
                </Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.reviewedContainer}>
                <Ionicons
                  name="checkmark-circle"
                  size={17}
                  color="#34734A"
                />

                <Text style={styles.reviewedText}>
                  Reviewed
                </Text>
              </View>
            )}
          </View>
        )}
      </View>
    );
  };

  // MAIN SCREEN
  return (
    <View style={styles.container}>
      {/* HEADER */}
      <View style={styles.header}>
        <View>
          <Text style={styles.eyebrow}>YOUR APPOINTMENTS</Text>
          <Text style={styles.title}>My Bookings</Text>
          <Text style={styles.subtitle}>
            Keep track of your grooming appointments.
          </Text>
        </View>

        <TouchableOpacity
          style={styles.refreshButton}
          onPress={() => fetchBookings(true)}
          disabled={loading || refreshing}
        >
          <Ionicons
            name="refresh-outline"
            size={21}
            color={Colors.primary}
          />
        </TouchableOpacity>
      </View>

      {/* TABS */}
      <View style={styles.tabs}>
        <TouchableOpacity
          style={[
            styles.tab,
            activeTab === 'upcoming' && styles.activeTab,
          ]}
          onPress={() => setActiveTab('upcoming')}
        >
          <Text
            style={[
              styles.tabText,
              activeTab === 'upcoming' && styles.activeTabText,
            ]}
          >
            Upcoming
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.tab,
            activeTab === 'past' && styles.activeTab,
          ]}
          onPress={() => setActiveTab('past')}
        >
          <Text
            style={[
              styles.tabText,
              activeTab === 'past' && styles.activeTabText,
            ]}
          >
            Past
          </Text>
        </TouchableOpacity>
      </View>

      {/* BOOKINGS LIST */}
      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator
            size="large"
            color={Colors.secondary}
          />

          <Text style={styles.stateText}>
            Loading your bookings...
          </Text>
        </View>
      ) : error ? (
        <View style={styles.centerState}>
          <Ionicons
            name="alert-circle-outline"
            size={42}
            color={Colors.textMuted}
          />

          <Text style={styles.stateTitle}>
            Something went wrong
          </Text>

          <Text style={styles.stateText}>
            {error}
          </Text>

          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => fetchBookings()}
          >
            <Text style={styles.retryText}>Try Again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => fetchBookings(true)}
              tintColor={Colors.secondary}
            />
          }
        >
          {bookings.length > 0 ? (

            bookings.map(renderBookingCard)
          ) : (
            <View style={styles.emptyState}>
              <View style={styles.emptyIcon}>
                <Ionicons
                  name="calendar-clear-outline"
                  size={34}
                  color={Colors.secondary}
                />
              </View>

              <Text style={styles.emptyTitle}>
                {activeTab === 'upcoming'
                  ? 'No upcoming appointments'
                  : 'No past appointments'}
              </Text>

              <Text style={styles.emptyText}>
                {activeTab === 'upcoming'
                  ? 'Your upcoming salon appointments will appear here.'
                  : 'Your completed appointments will appear here.'}
              </Text>
            </View>
          )}
        </ScrollView>
      )}

      {/* REVIEW MODAL - ONLY HERE */}
      <Modal
        visible={reviewModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!submittingReview) {
            setReviewModalVisible(false);
          }
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.reviewModal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                Rate Your Experience
              </Text>

              <TouchableOpacity
                onPress={() => setReviewModalVisible(false)}
                disabled={submittingReview}
              >
                <Ionicons
                  name="close"
                  size={24}
                  color={Colors.primary}
                />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSubtitle}>
              How was your experience with the barber?
            </Text>

            {/* STAR RATING */}
            <View style={styles.ratingContainer}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity
                  key={star}
                  onPress={() => setReviewRating(star)}
                  disabled={submittingReview}
                >
                  <Ionicons
                    name={
                      star <= reviewRating
                        ? 'star'
                        : 'star-outline'
                    }
                    size={34}
                    color="#C18D4E"
                  />
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.ratingLabel}>
              {reviewRating} out of 5
            </Text>

            {/* OPTIONAL COMMENT */}
            <Text style={styles.commentLabel}>
              Your Comment (Optional)
            </Text>

            <TextInput
              style={styles.reviewInput}
              placeholder="Share your experience..."
              placeholderTextColor={Colors.textMuted}
              multiline
              numberOfLines={4}
              maxLength={500}
              value={reviewComment}
              onChangeText={setReviewComment}
              textAlignVertical="top"
              editable={!submittingReview}
            />

            <Text style={styles.characterCount}>
              {reviewComment.length}/500
            </Text>

            {/* SUBMIT */}
            <TouchableOpacity
              style={[
                styles.submitReviewButton,
                submittingReview && styles.disabledReviewButton,
              ]}
              onPress={handleSubmitReview}
              disabled={submittingReview}
            >
              {submittingReview ? (
                <ActivityIndicator color={Colors.background} />
              ) : (
                <Text style={styles.submitReviewText}>
                  Submit Review
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};


const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    paddingHorizontal: 22,
    paddingTop: 58,
    paddingBottom: 22,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  eyebrow: {
    fontSize: 10,
    letterSpacing: 2,
    fontWeight: '700',
    color: Colors.secondary,
    marginBottom: 7,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: Colors.primary,
  },
  subtitle: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 6,
  },
  refreshButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  tabs: {
    flexDirection: 'row',
    marginHorizontal: 22,
    marginBottom: 20,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: 12,
    padding: 4,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 9,
  },
  activeTab: {
    backgroundColor: Colors.surface,
  },
  tabText: {
    fontSize: 14,
    fontWeight: '500',
    color: Colors.textMuted,
  },
  activeTabText: {
    color: Colors.primary,
    fontWeight: '700',
  },
  listContent: {
    paddingHorizontal: 22,
    paddingBottom: 30,
  },
  bookingCard: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    padding: 17,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  expiredBookingCard: {
    backgroundColor: '#F0EFEC',
    borderColor: '#DAD8D2',
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  salonInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 8,
  },
  salonIcon: {
    width: 43,
    height: 43,
    borderRadius: 12,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
  },
  expiredSalonIcon: {
    backgroundColor: '#E5E3DE',
  },
  salonText: {
    flex: 1,
  },
  salonName: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.primary,
  },
  salonAddress: {
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 4,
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
  statusRefreshButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: 12,
    paddingVertical: 5,
  },
  statusRefreshText: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.secondary,
    marginLeft: 6,
  },
  expiredNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#E8E7E3',
    borderRadius: 10,
    padding: 12,
    marginTop: 12,
  },
  expiredNoticeContent: {
    flex: 1,
    marginLeft: 9,
  },
  expiredNoticeTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#68665F',
    marginBottom: 4,
  },
  expiredNoticeText: {
    fontSize: 11,
    lineHeight: 17,
    color: '#77746E',
  },
  expiredText: {
    color: '#77746E',
  },
  expiredDetailText: {
    color: '#89867F',
  },
  cardDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 15,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 11,
  },
  detailText: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginLeft: 10,
  },
  servicesSection: {
    backgroundColor: Colors.background,
    borderRadius: 10,
    padding: 12,
    marginTop: 4,
  },
  expiredServicesSection: {
    backgroundColor: '#E9E8E4',
  },
  sectionLabel: {
    fontSize: 10,
    letterSpacing: 1.2,
    fontWeight: '700',
    color: Colors.textMuted,
    marginBottom: 10,
  },
  serviceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 7,
  },
  serviceName: {
    flex: 1,
    fontSize: 12,
    color: Colors.textSecondary,
    marginRight: 10,
  },
  servicePrice: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.primary,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalLabel: {
    fontSize: 9,
    letterSpacing: 1,
    color: Colors.textMuted,
    fontWeight: '700',
  },
  totalAmount: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.primary,
    marginTop: 4,
  },
  appointmentCode: {
    fontSize: 10,
    color: Colors.textMuted,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 30,
  },
  stateText: {
    fontSize: 13,
    color: Colors.textMuted,
    textAlign: 'center',
    marginTop: 10,
    lineHeight: 20,
  },
  stateTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.primary,
    marginTop: 14,
  },
  retryButton: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 25,
    paddingVertical: 11,
    borderRadius: 9,
    marginTop: 18,
  },
  retryText: {
    color: Colors.white,
    fontWeight: '600',
    fontSize: 13,
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 75,
  },
  emptyIcon: {
    width: 75,
    height: 75,
    borderRadius: 38,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 19,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.primary,
  },
  emptyText: {
    fontSize: 13,
    color: Colors.textMuted,
    textAlign: 'center',
    lineHeight: 20,
    marginTop: 8,
  },
  reviewSection: {
    marginTop: 15,
    paddingTop: 13,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },

  reviewButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    paddingVertical: 12,
    borderRadius: 9,
  },

  reviewButtonText: {
    color: Colors.background,
    fontSize: 13,
    fontWeight: '700',
    marginLeft: 8,
  },

  reviewedContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },

  reviewedText: {
    color: '#34734A',
    fontSize: 13,
    fontWeight: '600',
    marginLeft: 7,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },

  reviewModal: {
    backgroundColor: Colors.surface,
    borderRadius: 18,
    padding: 20,
  },

  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  modalTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.primary,
  },

  modalSubtitle: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 12,
  },

  ratingContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 13,
    marginTop: 22,
  },

  ratingLabel: {
    textAlign: 'center',
    color: Colors.secondary,
    fontWeight: '600',
    marginTop: 10,
  },

  commentLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.primary,
    marginTop: 23,
    marginBottom: 9,
  },

  reviewInput: {
    minHeight: 110,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    padding: 12,
    color: Colors.primary,
    fontSize: 13,
  },

  characterCount: {
    textAlign: 'right',
    fontSize: 10,
    color: Colors.textMuted,
    marginTop: 5,
  },

  submitReviewButton: {
    backgroundColor: Colors.primary,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 20,
  },

  disabledReviewButton: {
    opacity: 0.6,
  },

  submitReviewText: {
    color: Colors.background,
    fontWeight: '700',
    fontSize: 14,
  },
  paymentButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    paddingVertical: 13,
    borderRadius: 10,
    marginTop: 15,
  },

  paymentButtonText: {
    color: Colors.background,
    fontSize: 13,
    fontWeight: '700',
    marginLeft: 8,
  },
});

export default BookingsScreen;
