
import React, { useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Pressable,
  TextInput,
  Alert,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';

import useNotificationStore from '../../store/useNotificationStore';
import { actionError, barberDetail, requestDeadline } from '../../services/appointmentActions';
import useBarberAction from '../../hooks/useBarberAction';
import formatDuration from '../../utils/formatDuration';
import { serverNow } from '../../utils/serverClock';
import { respondByText } from '../../utils/respondBy';
import { t } from '../../utils/barberText';

// What a booking that is no longer waiting for an answer means for the barber.
const OVER = {
  CONFIRMED: 'This appointment is confirmed.',
  IN_PROGRESS: 'This service is in progress.',
  COMPLETED: 'This service is completed.',
  CANCELLED: 'This booking was cancelled.',
  REJECTED: 'This request was rejected.',
  EXPIRED: 'This request expired.',
  NO_SHOW: 'The customer did not arrive.',
  PENDING_CUSTOMER: 'Waiting for the customer to pay the deposit.',
  PENDING_CUSTOMER_RESCHEDULE: 'Waiting for the customer to answer your new time.',
};

const BookingRequestDetailsScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();

  const { bookingId, notificationId, sentAt, account } = route.params || {};
  const [bookingRequestDetails, setDetails] = useState(null);
  const [bookingRequestError, setError] = useState('');
  const [bookingRequestLoading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  const { run, working: actionLoading, current, owner } = useBarberAction(bookingId);
  const [reason, setReason] = useState('');
  const [currentTime, setCurrentTime] = useState(serverNow());

  // Prevent expiration alert from appearing multiple times
  const expiryAlertShown = useRef(false);

  // A late response for an earlier tap must not replace the currently visible booking.
  useEffect(() => {
    let active = true;
    expiryAlertShown.current = false;
    setDetails(null);
    setLoading(true);
    setError('');
    if (account && account !== owner) {
      setError('Sign in to the correct account to view this request.');
      setLoading(false);
      return;
    }
    barberDetail(bookingId, owner).then(row => {
      if (!active) return;
      setDetails(row);
      // A push may open this screen before the inbox has loaded.
      if (notificationId && sentAt && navigation.isFocused()) {
        const inbox = useNotificationStore.getState();
        const cached = inbox.notifications.find(item => item._id === notificationId);
        if (!cached || (cached.bookingId === bookingId && Date.parse(cached.sentAt) === Date.parse(sentAt))) {
          inbox.markAsRead(notificationId);
        }
      }
    }).catch(error => { if (active) setError(actionError(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [bookingId, owner, reload, account, notificationId, sentAt, navigation]);

  useEffect(() => { setReason(''); }, [bookingId]);

  // Update countdown every second
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(serverNow());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  const booking = bookingRequestDetails?.bookingId === bookingId &&
    bookingRequestDetails?.barberId === owner ? bookingRequestDetails : null;

  // Countdown calculation
  const expiryTime = requestDeadline(booking);
  const offPeak = booking?.status === 'PENDING_BARBER_APPROVAL';
  const isPending = offPeak || booking?.status === 'PENDING_BARBER';

  const hasValidExpiry =
    expiryTime !== null && Number.isFinite(expiryTime);

  const remainingMs = hasValidExpiry
    ? Math.max(0, expiryTime - currentTime)
    : null;

  const isExpired = isPending && hasValidExpiry && remainingMs === 0;

  const formatCountdown = (milliseconds) => {
    if (milliseconds === null) return 'Unavailable';

    const totalSeconds = Math.floor(milliseconds / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;

    return `${String(minutes).padStart(2, '0')}:${String(
      seconds
    ).padStart(2, '0')}`;
  };

  // Automatically close screen when request expires
  useEffect(() => {
    if (actionLoading || !booking || !isExpired || expiryAlertShown.current) {
      return;
    }

    expiryAlertShown.current = true;

    Alert.alert(
      'Request Expired',
      'The response deadline for this booking has passed.',
      [
        {
          text: 'OK',
          onPress: () => {
            if (navigation.isFocused()) navigation.goBack();
          },
        },
      ],
      { cancelable: false }
    );
  }, [
    booking,
    actionLoading,
    isExpired,
    navigation,
  ]);

  const formatDate = (date) => {
    if (!date) return 'N/A';

    const parsedDate = new Date(`${date}T00:00:00`);

    if (Number.isNaN(parsedDate.getTime())) return date;

    return parsedDate.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
  };

  const formatTime = (time) => {
    if (!time) return 'N/A';

    const [hours, minutes] = time.split(':');
    const date = new Date();

    date.setHours(Number(hours), Number(minutes));

    return date.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  const canAnswer = !actionLoading && hasValidExpiry && !isExpired;
  const decide = action => {
    if (!canAnswer || !current()) return;
    const reject = action === 'REJECT';
    if (reject && reason.trim().length < 3) {
      Alert.alert('Reason required', 'Enter at least three characters for the customer.');
      return;
    }
    const prompt = offPeak ? 'The deposit has already been taken.'
      : 'The customer will be asked to pay the deposit.';
    Alert.alert(reject ? 'Reject booking?' : 'Accept booking?', reject ? reason.trim() : prompt, [
      { text: 'Back', style: 'cancel' },
      { text: reject ? 'Reject' : 'Accept', onPress: () =>
        run(action, { status: booking.status, reason }, result => {
          Alert.alert('Booking updated', result.message || result.status.replace(/_/g, ' '));
          navigation.goBack();
        }) },
    ]);
  };

  // Loading state
  if (bookingRequestLoading && !booking) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#262522" />
        <Text style={styles.loadingText}>
          {t('Loading booking details...')}
        </Text>
      </View>
    );
  }

  // Error state
  if (bookingRequestError && !booking) {
    return (
      <View style={styles.centerContainer}>
        <Text style={styles.errorText}>{bookingRequestError}</Text>

        <Pressable
          style={styles.retryButton}
          onPress={() => setReload(value => value + 1)}
        >
          <Text style={styles.retryButtonText}>{t('Try Again')}</Text>
        </Pressable>
        <Pressable style={styles.retryButton} onPress={() => navigation.goBack()}>
          <Text style={styles.retryButtonText}>{t('Back')}</Text>
        </Pressable>
      </View>
    );
  }

  if (!booking) {
    return (
      <View style={styles.centerContainer}>
        <Text style={styles.errorText}>
          {t('Booking details not available.')}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.heading}>{t('Booking Request')}</Text>
          <Text style={styles.subtitle}>
            {t("Review the customer's booking details")}
          </Text>
        </View>

        {/* Countdown */}
        {isPending && (
          <View style={styles.timerCard}>
            <Text style={styles.timerLabel}>
              {isExpired ? t('Request Expired') : offPeak ? t('Respond before') : t('Time Remaining')}
            </Text>

            {/* Off-peak: a fixed time, not a countdown that could read hundreds of minutes. */}
            <Text
              style={[
                styles.timerValue,
                offPeak && styles.timerValueSmall,
                isExpired && styles.expiredText,
              ]}
            >
              {offPeak && hasValidExpiry
                ? respondByText(expiryTime, currentTime)
                : formatCountdown(remainingMs)}
            </Text>

            <Text style={styles.timerHint}>
              {offPeak ? t('Off-peak deposit received. Respond at least one hour before the visit.') : t('Please review this request before the timer expires.')}
            </Text>
          </View>
        )}

        {/* Booking Information */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{t('Booking Information')}</Text>

          <InfoRow
            label="Status"
            value={booking.status}
          />

          <InfoRow
            label="Date"
            value={formatDate(booking.date)}
          />

          <InfoRow
            label="Start Time"
            value={formatTime(booking.startTime)}
          />

          <InfoRow
            label="End Time"
            value={formatTime(booking.endTime)}
          />

          <InfoRow
            label="Duration"
            value={`${booking.totalDuration || 0} minutes`}
          />
        </View>

        {/* Customer Information */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{t('Customer Information')}</Text>

          <InfoRow
            label="Customer Name"
            value={booking.customer?.name}
          />

          <InfoRow
            label="Phone Number"
            value={booking.customer?.phone}
          />
        </View>

        {/* Branch Information */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{t('Salon Information')}</Text>

          <InfoRow
            label="Branch"
            value={booking.branch?.name}
          />

          <InfoRow
            label="Address"
            value={booking.branch?.address}
          />
        </View>

        {/* Services */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{t('Selected Services')}</Text>

          {booking.services?.length > 0 ? (
            booking.services.map((service, index) => (
              <View
                key={service.serviceId || index}
                style={styles.serviceItem}
              >
                <View style={styles.serviceInfo}>
                  <Text style={styles.serviceName}>
                    {service.name}
                  </Text>

                  <Text style={styles.serviceDuration}>
                    {formatDuration(service.durationMinutes)}
                  </Text>
                </View>

                <Text style={styles.servicePrice}>
                  Rs. {service.price}
                </Text>
              </View>
            ))
          ) : (
            <Text style={styles.emptyText}>
              {t('No services found.')}
            </Text>
          )}
        </View>

        {/* Payment Information */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{t('Payment Summary')}</Text>

          <InfoRow
            label="Total Amount"
            value={`Rs. ${booking.totalAmount ?? 0}`}
          />

          <InfoRow
            label="Required Deposit"
            value={`Rs. ${booking.depositAmount ?? 0}`}
          />
        </View>

        {/* Action Buttons */}
        {isPending && (
          <View style={styles.actionContainer}>
            <TextInput style={{ backgroundColor: '#fff', padding: 12, borderRadius: 10 }}
              value={reason} onChangeText={setReason} maxLength={500} multiline
              editable={!actionLoading} placeholder={t('Reason if rejecting (shown to customer)')}
              accessibilityLabel="Rejection reason" />
            <Pressable
              style={[
                styles.acceptButton,
                !canAnswer && styles.disabledButton,
              ]}
              onPress={() => decide('ACCEPT')}
              disabled={!canAnswer}
            >
              {actionLoading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.acceptButtonText}>
                  {t('Accept Request')}
                </Text>
              )}
            </Pressable>

            <Pressable
              style={[
                styles.rejectButton,
                !canAnswer && styles.disabledButton,
              ]}
              onPress={() => decide('REJECT')}
              disabled={!canAnswer}
            >
              <Text style={styles.rejectButtonText}>
                {t('Reject Request')}
              </Text>
            </Pressable>
          </View>
        )}

        {!isPending && (
          <View style={styles.statusMessage}>
            <Text style={styles.statusMessageText}>
              {t(OVER[booking?.status] || 'This booking request is no longer pending.')}
            </Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
};

// Reusable information row
const InfoRow = ({ label, value }) => (
  <View style={styles.infoRow}>
    <Text style={styles.infoLabel}>{t(label)}</Text>
    <Text style={styles.infoValue}>{value || 'N/A'}</Text>
  </View>
);

export default BookingRequestDetailsScreen;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F0EBE3',
  },

  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },

  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F0EBE3',
    padding: 20,
  },

  header: {
    marginBottom: 20,
  },

  heading: {
    fontSize: 25,
    fontWeight: '700',
    color: '#262522',
  },

  subtitle: {
    fontSize: 14,
    color: '#706A62',
    marginTop: 5,
  },

  timerCard: {
    backgroundColor: '#262522',
    padding: 22,
    borderRadius: 16,
    alignItems: 'center',
    marginBottom: 20,
  },

  timerLabel: {
    color: '#F0EBE3',
    fontSize: 15,
  },

  timerValue: {
    color: '#FFFFFF',
    fontSize: 36,
    fontWeight: '700',
    marginVertical: 8,
  },

  timerValueSmall: {
    fontSize: 24,
    textAlign: 'center',
  },

  expiredText: {
    color: '#F28B82',
  },

  timerHint: {
    color: '#B7AA9A',
    fontSize: 12,
    textAlign: 'center',
  },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 18,
    marginBottom: 16,
  },

  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#262522',
    marginBottom: 15,
  },

  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F0EBE3',
    gap: 12,
  },

  infoLabel: {
    flex: 1,
    fontSize: 13,
    color: '#706A62',
  },

  infoValue: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#262522',
    textAlign: 'right',
  },

  serviceItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F0EBE3',
    gap: 12,
  },

  serviceInfo: {
    flex: 1,
  },

  serviceName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#262522',
  },

  serviceDuration: {
    fontSize: 12,
    color: '#706A62',
    marginTop: 4,
  },

  servicePrice: {
    fontSize: 14,
    fontWeight: '700',
    color: '#262522',
  },

  emptyText: {
    color: '#706A62',
    fontSize: 13,
  },

  actionContainer: {
    marginTop: 5,
    gap: 12,
  },

  acceptButton: {
    backgroundColor: '#262522',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
  },

  acceptButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },

  rejectButton: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#B7AA9A',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
  },

  rejectButtonText: {
    color: '#262522',
    fontSize: 15,
    fontWeight: '700',
  },

  disabledButton: {
    opacity: 0.5,
  },

  statusMessage: {
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderRadius: 12,
    marginTop: 5,
  },

  statusMessageText: {
    color: '#706A62',
    textAlign: 'center',
    fontSize: 14,
  },

  loadingText: {
    marginTop: 12,
    color: '#706A62',
  },

  errorText: {
    color: '#B42318',
    fontSize: 14,
    textAlign: 'center',
  },

  retryButton: {
    backgroundColor: '#262522',
    paddingHorizontal: 25,
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 15,
  },

  retryButtonText: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
});
