import { ui, touch } from '../../theme/luxury';

import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
} from 'react-native';
import formatDuration from '../../utils/formatDuration';
import RiskBadge from './RiskBadge';
import { t } from '../../utils/barberText';

const TodayAppointmentCard = ({ appointment, onPress }) => {
  if (!appointment) return null;

  const customerName =
    appointment.customer?.name ||
    appointment.customer?.fullName ||
    'Customer';

  const serviceName =
    typeof appointment.service === 'string'
      ? appointment.service
      : appointment.service?.name ||
        appointment.service?.serviceName ||
        'Service';

  const getTime = (value) => {
    if (!value) return 'Time not available';

    // Already formatted time, e.g. 10:30 AM
    if (typeof value === 'string' && /AM|PM/i.test(value)) {
      return value;
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return value;

    return date.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  };

  const getStatusStyle = (status) => {
    switch (status?.toUpperCase()) {
      case 'CONFIRMED':
      case 'ACCEPTED':
        return styles.confirmed;

      case 'IN_PROGRESS':
        return styles.inProgress;

      case 'COMPLETED':
        return styles.completed;

      case 'PENDING':
      case 'PENDING_BARBER_APPROVAL':
        return styles.pending;

      default:
        return styles.defaultStatus;
    }
  };

  const formatStatus = (status) => {
    if (!status) return 'Pending';

    return status
      .toLowerCase()
      .replaceAll('_', ' ')
      .replace(/\b\w/g, (char) => char.toUpperCase());
  };

  return (
    <Pressable
      style={touch(styles.card)}
      onPress={onPress}
      disabled={!onPress}
    >
      <View style={styles.topRow}>
        <View style={styles.customerSection}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {customerName.charAt(0).toUpperCase()}
            </Text>
          </View>

          <View style={styles.customerInfo}>
            <Text style={styles.customerName} numberOfLines={1}>
              {customerName}
            </Text>

            <Text style={styles.appointmentCode} numberOfLines={1}>
              {serviceName}
            </Text>
          </View>
        </View>

        <View style={[styles.statusBadge, getStatusStyle(appointment.status)]}>
          <Text style={styles.statusText}>
            {t(formatStatus(appointment.status))}
          </Text>
        </View>
      </View>

      <RiskBadge booking={appointment} status={appointment.status} style={styles.risk} />

      <View style={styles.divider} />

      <View style={styles.bottomRow}>
        <Text style={styles.detailValue}>{getTime(appointment.startTime)}</Text>
        <Text style={[styles.duration, styles.grow]}>
          {appointment.durationMinutes
            ? formatDuration(appointment.durationMinutes)
            : ''}
        </Text>
        <Text style={styles.price}>Rs. {appointment.price ?? 0}</Text>
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  card: { padding: 14, marginBottom: 10, borderWidth: 1, borderColor: '#E8E2DA', ...ui.card },

  risk: {
    marginTop: 10,
  },

  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  customerSection: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },

  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#D8D0C5',
    alignItems: 'center',
    justifyContent: 'center',
  },

  avatarText: {
    fontSize: 17,
    fontWeight: '700',
    color: '#262522',
  },

  customerInfo: {
    marginLeft: 11,
    flex: 1,
  },

  customerName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#262522',
  },

  appointmentCode: {
    fontSize: 12,
    color: '#8A837A',
    marginTop: 4,
  },

  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
  },

  confirmed: {
    backgroundColor: '#E7F2EA',
  },

  inProgress: {
    backgroundColor: '#F9EBD8',
  },

  completed: {
    backgroundColor: '#E8E8E8',
  },

  pending: {
    backgroundColor: '#F5EBD5',
  },

  defaultStatus: {
    backgroundColor: '#EFECE7',
  },

  statusText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#4B463F',
  },

  divider: {
    height: 1,
    backgroundColor: '#EEEAE4',
    marginVertical: 10,
  },

  grow: {
    flex: 1,
  },

  detailValue: {
    fontSize: 13,
    fontWeight: '600',
    color: '#262522',
  },

  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },

  price: {
    fontSize: 14,
    fontWeight: '700',
    color: '#262522',
  },

  duration: {
    fontSize: 12,
    color: '#8A837A',
  },
});

export default TodayAppointmentCard;
