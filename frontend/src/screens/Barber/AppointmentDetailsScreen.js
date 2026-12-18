
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  Alert,
  ActivityIndicator,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../../constants/Colors';
import useAuthStore from '../../store/useAuthStore';
import useBarberStore from '../../store/useBarberStore';
import useBarberAppointmentsStore from '../../store/useBarberAppointmentsStore';
import formatDuration from '../../utils/formatDuration';

/* Helpers */

const formatMoney = (amount) =>
  `PKR ${Number(amount || 0).toLocaleString('en-PK')}`;

const formatDate = (date) => {
  if (!date) return 'Not available';

  const d = new Date(date);

  if (Number.isNaN(d.getTime())) return 'Not available';

  return d.toLocaleDateString('en-PK', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

const formatTime = (time) => {
  if (!time) return 'Not available';

  // Handle HH:mm format
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(time)) {
    const [hours, minutes] = time.split(':').map(Number);
    const period = hours >= 12 ? 'PM' : 'AM';
    const formattedHour = hours % 12 || 12;

    return `${String(formattedHour).padStart(2, '0')}:${String(minutes).padStart(2, '0')} ${period}`;
  }

  // Handle ISO date strings
  const d = new Date(time);

  if (Number.isNaN(d.getTime())) return 'Not available';

  return d.toLocaleTimeString('en-PK', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

const getInitials = (name = '') =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');

const STATUS_LABELS = {
  PENDING_BARBER: 'New Request',
  PENDING_BARBER_APPROVAL: 'New Request',
  PENDING_CUSTOMER: 'Waiting for Payment',
  ACCEPTED: 'Waiting for Payment',
  CONFIRMED: 'Confirmed',
  IN_PROGRESS: 'In Progress',
  COMPLETED: 'Completed',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
};

const STATUS_COLORS = {
  PENDING_BARBER: '#C18D4E',
  PENDING_BARBER_APPROVAL: '#C18D4E',
  PENDING_CUSTOMER: '#C18D4E',
  ACCEPTED: '#C18D4E',
  CONFIRMED: '#4A9B70',
  IN_PROGRESS: '#4A9B70',
  COMPLETED: '#4A9B70',
  REJECTED: Colors.error,
  CANCELLED: Colors.error,
  EXPIRED: Colors.error,
};

/* Screen */

export default function AppointmentDetailsScreen({ navigation, route }) {
  const appointmentId = route?.params?.appointmentId;

  const user = useAuthStore((s) => s.user);
  const dashboardAppointments = useBarberStore((s) => s.appointments);

  const {
    appointments,
    actionId,
    confirmAppointment,
    _setStatus,
  } = useBarberAppointmentsStore();

  const base = useMemo(
    () =>
      appointments.find((a) => a._id === appointmentId) ||
      dashboardAppointments.find((a) => a._id === appointmentId) ||
      route?.params?.booking ||
      null,
    [appointments, dashboardAppointments, appointmentId, route?.params?.booking]
  );

  const [localStatus, setLocalStatus] = useState(null);

  const status =
    localStatus ||
    base?.statusId?.name ||
    base?.status?.name ||
    base?.status ||
    'UNKNOWN';

  const busy = actionId === base?._id;

  const fetchAppointments = useBarberAppointmentsStore(
    (s) => s.fetchAppointments
  );

  const baseStatus =
    base?.statusId?.name ||
    base?.status?.name ||
    (typeof base?.status === 'string' ? base.status : null);

  // A fresh status from the server replaces the optimistic local one
  useEffect(() => {
    setLocalStatus(null);
  }, [baseStatus]);

  const isWaitingPayment =
    status === 'PENDING_CUSTOMER' || status === 'ACCEPTED';

  // Payment hold countdown
  const holdExpiresAt = base?.holdExpiresAt
    ? new Date(base.holdExpiresAt).getTime()
    : null;

  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!isWaitingPayment || !holdExpiresAt) return undefined;

    setNow(Date.now());

    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  }, [isWaitingPayment, holdExpiresAt]);

  const secondsLeft = holdExpiresAt
    ? Math.max(0, Math.ceil((holdExpiresAt - now) / 1000))
    : null;

  const paymentTimedOut = isWaitingPayment && secondsLeft === 0;

  // Keep checking while waiting, so a payment shows up on this screen
  useEffect(() => {
    if (!isWaitingPayment) return undefined;

    const poll = setInterval(() => {
      fetchAppointments();
    }, 15000);

    return () => clearInterval(poll);
  }, [isWaitingPayment, fetchAppointments]);

  // One more check as soon as the timer ends
  useEffect(() => {
    if (paymentTimedOut) fetchAppointments();
  }, [paymentTimedOut, fetchAppointments]);

  // Show a confirmation when the customer pays while this screen is open
  const previousStatus = useRef(status);
  const [justPaid, setJustPaid] = useState(false);

  useEffect(() => {
    const wasWaiting = ['PENDING_CUSTOMER', 'ACCEPTED'].includes(
      previousStatus.current
    );

    if (wasWaiting && status === 'CONFIRMED') setJustPaid(true);

    previousStatus.current = status;
  }, [status]);

  const customerName = base?.customer?.name ||
    base?.customerId?.name ||
    'Customer';

  const branchName =
    base?.branchId?.name ||
    base?.branch?.name ||
    'Trimly Salon';

  const services = base?.services?.length
    ? base.services
    : base?.service
      ? [{
          name: base.service.name,
          price: base.price || 0,
          durationMinutes: base.durationMinutes || 0,
        }]
      : [];

  const totalAmount =
    base?.totalAmount ??
    services.reduce((sum, service) => sum + Number(service.price || 0), 0);

  const statusColor = STATUS_COLORS[status] || Colors.textSecondary;

  /* Actions */

  const handleAccept = async () => {
    try {
      await confirmAppointment(base._id);
      setLocalStatus('PENDING_CUSTOMER');
    } catch (error) {
      Alert.alert('Error', error.message || 'Unable to accept booking.');
    }
  };

  const handleReject = () => {
    Alert.alert(
      'Reject Booking',
      'Are you sure you want to reject this appointment?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reject',
          style: 'destructive',
          onPress: () => {
            _setStatus(base._id, 'REJECTED');
            setLocalStatus('REJECTED');
          },
        },
      ]
    );
  };

  const handleOpenService = () => {
    navigation.navigate('ServiceInProgress', {
      booking: {
        ...base,
        status,
      },
    });
  };

  const handleOpenChat = () => {
    navigation.navigate('Inbox', {
      screen: 'ChatScreen',
      params: { bookingId: base._id },
      initial: false,
    });
  };

  const renderActions = () => {
    if (status === 'PENDING_BARBER' || status === 'PENDING_BARBER_APPROVAL') {
      return (
        <View style={styles.actionRow}>
          <TouchableOpacity
            style={styles.rejectButton}
            onPress={handleReject}
            disabled={busy}
          >
            <Text style={styles.rejectText}>Reject</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.primaryButton, busy && styles.disabled]}
            onPress={handleAccept}
            disabled={busy}
          >
            {busy ? (
              <ActivityIndicator color={Colors.primary} />
            ) : (
              <Text style={styles.primaryText}>Accept Booking</Text>
            )}
          </TouchableOpacity>
        </View>
      );
    }

    if (status === 'PENDING_CUSTOMER' || status === 'ACCEPTED') {
      const timerText =
        secondsLeft != null
          ? `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`
          : null;

      return (
        <View style={styles.paymentBox}>
          <View style={styles.paymentHeader}>
            <Ionicons
              name={paymentTimedOut ? 'close-circle-outline' : 'time-outline'}
              size={20}
              color={paymentTimedOut ? Colors.error : Colors.textGold}
            />

            <Text style={styles.paymentTitle}>
              {paymentTimedOut
                ? 'Payment time expired'
                : 'Waiting for customer payment'}
            </Text>

            {timerText && !paymentTimedOut ? (
              <Text style={styles.paymentTimer}>{timerText}</Text>
            ) : null}
          </View>

          <Text style={styles.paymentText}>
            {paymentTimedOut
              ? 'The customer did not pay the deposit in time. This booking will be cancelled.'
              : `Waiting for customer to pay the deposit${
                  base?.depositAmount
                    ? ` (${formatMoney(base.depositAmount)})`
                    : ''
                }. This screen updates automatically when payment is received.`}
          </Text>
        </View>
      );
    }

    if (status === 'EXPIRED') {
      return (
        <View style={[styles.paymentBox, styles.expiredBox]}>
          <View style={styles.paymentHeader}>
            <Ionicons
              name="close-circle-outline"
              size={20}
              color={Colors.error}
            />
            <Text style={styles.paymentTitle}>Booking expired</Text>
          </View>

          <Text style={styles.paymentText}>
            This booking was not completed in time and is no longer active.
          </Text>
        </View>
      );
    }

    if (status === 'CONFIRMED' || status === 'IN_PROGRESS') {
      return (
        <View style={{ gap: 10 }}>
          {justPaid && status === 'CONFIRMED' && (
            <View style={[styles.paymentBox, styles.paidBox]}>
              <View style={styles.paymentHeader}>
                <Ionicons
                  name="checkmark-circle"
                  size={20}
                  color={Colors.success}
                />
                <Text style={styles.paymentTitle}>Payment received</Text>
              </View>

              <Text style={styles.paymentText}>
                The customer paid the deposit. This booking is now confirmed.
              </Text>
            </View>
          )}

          <View style={styles.actionRow}>
            <TouchableOpacity
              style={styles.primaryButton}
              onPress={handleOpenService}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryText}>
                {status === 'CONFIRMED' ? 'Start Service' : 'Continue Service'}
              </Text>
              <Ionicons
                name="arrow-forward"
                size={18}
                color={Colors.primary}
              />
            </TouchableOpacity>
          </View>

          {status === 'CONFIRMED' && (
            <TouchableOpacity
              style={[
                styles.primaryButton,
                {
                  flex: 0,
                  backgroundColor: Colors.surface,
                  borderWidth: 1,
                  borderColor: Colors.accent,
                },
              ]}
              onPress={handleOpenChat}
              activeOpacity={0.85}
            >
              <Ionicons
                name="chatbubble-ellipses-outline"
                size={18}
                color={Colors.accent}
              />
              <Text style={[styles.primaryText, { color: Colors.accent }]}>
                Message Customer
              </Text>
            </TouchableOpacity>
          )}
        </View>
      );
    }

    if (status === 'COMPLETED') {
      return (
        <View style={styles.actionRow}>
          <TouchableOpacity
            style={[
              styles.primaryButton,
              {
                backgroundColor: Colors.surface,
                borderWidth: 1,
                borderColor: Colors.accent,
              },
            ]}
            onPress={handleOpenChat}
            activeOpacity={0.85}
          >
            <Ionicons
              name="chatbubbles-outline"
              size={18}
              color={Colors.accent}
            />
            <Text style={[styles.primaryText, { color: Colors.accent }]}>
              View Chat
            </Text>
          </TouchableOpacity>
        </View>
      );
    }

    return null;
  };

  /* Missing booking */

  if (!base) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="light-content" backgroundColor={Colors.primary} />

        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()}>
            <Ionicons name="chevron-back" size={24} color={Colors.white} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Appointment Details</Text>
          <View style={{ width: 24 }} />
        </View>

        <View style={styles.emptyContainer}>
          <Ionicons
            name="calendar-outline"
            size={42}
            color={Colors.textSecondary}
          />
          <Text style={styles.emptyText}>Appointment not found.</Text>
        </View>
      </SafeAreaView>
    );
  }

  /* UI */

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={Colors.primary} />

      {/* Header */}

      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          activeOpacity={0.7}
        >
          <Ionicons name="chevron-back" size={24} color={Colors.white} />
        </TouchableOpacity>

        <Text style={styles.headerTitle}>Appointment Details</Text>

        <View style={{ width: 24 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Status */}

        <View style={styles.statusContainer}>
          <View style={styles.statusLeft}>
            <View
              style={[
                styles.statusDot,
                { backgroundColor: statusColor },
              ]}
            />
            <Text style={[styles.statusText, { color: statusColor }]}>
              {STATUS_LABELS[status] || status}
            </Text>
          </View>

          <Text style={styles.bookingLabel}>APPOINTMENT</Text>
        </View>

        {/* Customer */}

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Customer</Text>

          <View style={styles.customerRow}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {getInitials(customerName)}
              </Text>
            </View>

            <View style={styles.customerInfo}>
              <Text style={styles.customerName}>{customerName}</Text>
              <Text style={styles.customerSub}>Booking customer</Text>
            </View>
          </View>
        </View>

        {/* Appointment information */}

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Appointment Information</Text>

          <InfoRow
            icon="calendar-outline"
            label="Date"
            value={formatDate(base.bookingDate)}
          />

          <InfoRow
            icon="time-outline"
            label="Time"
            value={formatTime(base.startTime)}
          />

          <InfoRow
            icon="business-outline"
            label="Branch"
            value={branchName}
          />

          {base.appointmentCode ? (
            <InfoRow
              icon="qr-code-outline"
              label="Appointment Code"
              value={base.appointmentCode}
              highlight
            />
          ) : null}
        </View>

        {/* Services */}

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Services</Text>

          {services.length > 0 ? (
            services.map((service, index) => (
              <View
                key={service._id || `${service.name}-${index}`}
                style={styles.serviceRow}
              >
                <View style={styles.serviceInfo}>
                  <Text style={styles.serviceName}>
                    {service.name || 'Service'}
                  </Text>

                  {!!service.durationMinutes && (
                    <Text style={styles.serviceDuration}>
                      {formatDuration(service.durationMinutes)}
                    </Text>
                  )}
                </View>

                <Text style={styles.servicePrice}>
                  {formatMoney(service.price)}
                </Text>
              </View>
            ))
          ) : (
            <Text style={styles.mutedText}>No service information available.</Text>
          )}

          <View style={styles.divider} />

          <View style={styles.amountRow}>
            <Text style={styles.amountLabel}>Total Amount</Text>
            <Text style={styles.amountValue}>
              {formatMoney(totalAmount)}
            </Text>
          </View>

          <View style={styles.amountRow}>
            <Text style={styles.amountLabel}>Deposit</Text>
            <Text style={styles.depositValue}>
              {formatMoney(base.depositAmount)}
            </Text>
          </View>
        </View>
      </ScrollView>

      {/* Bottom Action */}

      {renderActions() && (
        <View style={styles.actionBar}>
          {renderActions()}
        </View>
      )}
    </SafeAreaView>
  );
}

/* Reusable information row */

const InfoRow = ({ icon, label, value, highlight }) => (
  <View style={styles.infoRow}>
    <View style={styles.infoLeft}>
      <Ionicons
        name={icon}
        size={18}
        color={Colors.textSecondary}
      />
      <Text style={styles.infoLabel}>{label}</Text>
    </View>

    <Text
      style={[
        styles.infoValue,
        highlight && styles.highlightValue,
      ]}
    >
      {value}
    </Text>
  </View>
);

/* Styles */

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.background,
  },

  header: {
    height: 56,
    paddingHorizontal: 16,
    backgroundColor: Colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderDark,
  },

  headerTitle: {
    color: Colors.white,
    fontSize: 17,
    fontWeight: '600',
  },

  scrollContent: {
    padding: 16,
    paddingBottom: 24,
  },

  statusContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },

  statusLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },

  statusText: {
    fontSize: 13,
    fontWeight: '700',
  },

  bookingLabel: {
    color: Colors.textMuted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },

  card: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
  },

  sectionTitle: {
    color: Colors.text,
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 16,
  },

  customerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  avatarText: {
    color: Colors.accent,
    fontSize: 15,
    fontWeight: '700',
  },

  customerInfo: {
    marginLeft: 12,
    flex: 1,
  },

  customerName: {
    color: Colors.text,
    fontSize: 15,
    fontWeight: '700',
  },

  customerSub: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 4,
  },

  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },

  infoLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },

  infoLabel: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginLeft: 9,
  },

  infoValue: {
    color: Colors.text,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'right',
    flexShrink: 1,
    marginLeft: 12,
  },

  highlightValue: {
    color: Colors.textGold,
    fontWeight: '800',
    letterSpacing: 0.5,
  },

  serviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },

  serviceInfo: {
    flex: 1,
    marginRight: 12,
  },

  serviceName: {
    color: Colors.text,
    fontSize: 13,
    fontWeight: '600',
  },

  serviceDuration: {
    color: Colors.textSecondary,
    fontSize: 11,
    marginTop: 4,
  },

  servicePrice: {
    color: Colors.text,
    fontSize: 13,
    fontWeight: '700',
  },

  divider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 4,
  },

  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },

  amountLabel: {
    color: Colors.textSecondary,
    fontSize: 13,
  },

  amountValue: {
    color: Colors.text,
    fontSize: 15,
    fontWeight: '800',
  },

  depositValue: {
    color: Colors.textGold,
    fontSize: 13,
    fontWeight: '700',
  },

  mutedText: {
    color: Colors.textSecondary,
    fontSize: 12,
  },

  actionBar: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },

  actionRow: {
    flexDirection: 'row',
    gap: 10,
  },

  primaryButton: {
    flex: 1,
    minHeight: 48,
    backgroundColor: Colors.accent,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },

  primaryText: {
    color: Colors.primary,
    fontSize: 14,
    fontWeight: '800',
  },

  rejectButton: {
    flex: 0.8,
    minHeight: 48,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.error,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },

  rejectText: {
    color: Colors.error,
    fontSize: 14,
    fontWeight: '700',
  },

  disabled: {
    opacity: 0.6,
  },

  waitingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    gap: 8,
  },

  waitingText: {
    color: Colors.textSecondary,
    fontSize: 12,
  },

  paymentBox: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
  },

  paidBox: {
    borderColor: Colors.success,
  },

  expiredBox: {
    borderColor: Colors.error,
  },

  paymentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  paymentTitle: {
    flex: 1,
    color: Colors.text,
    fontSize: 14,
    fontWeight: '700',
  },

  paymentTimer: {
    color: Colors.secondary,
    fontSize: 14,
    fontWeight: '800',
  },

  paymentText: {
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 8,
  },

  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },

  emptyText: {
    color: Colors.textSecondary,
    fontSize: 14,
  },
});
