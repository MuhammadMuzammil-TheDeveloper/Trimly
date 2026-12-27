import { ui, touch } from '../../../theme/luxury';

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Modal,
  TextInput,
  Alert,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import AppointmentStatus from '../../../components/Owner/AppointmentStatus';
import {
  getCustomerName, getBarberName, getServiceName, formatDate, formatTime,
} from '../../../utils/ownerAppointments';
import Colors from '../../../constants/Colors';

const DetailRow = ({ icon, label, value }) => (
  <View style={styles.detailRow}>
    <View style={styles.detailIcon}>
      <Ionicons name={icon} size={17} color={Colors.secondary} />
    </View>

    <View style={styles.detailTextContainer}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value || 'Not provided'}</Text>
    </View>
  </View>
);

const ActionButton = ({ title, icon, onPress, variant = 'primary' }) => (
  <Pressable
    onPress={onPress}
    style={touch([
      styles.actionButton,
      variant === 'outline' && styles.outlineButton,
      variant === 'danger' && styles.dangerButton,
    ])}
  >
    <Ionicons
      name={icon}
      size={17}
      color={variant === 'primary' ? Colors.white : variant === 'danger' ? Colors.error : Colors.text}
    />
    <Text
      style={[
        styles.actionButtonText,
        variant === 'outline' && styles.outlineButtonText,
        variant === 'danger' && styles.dangerButtonText,
      ]}
    >
      {title}
    </Text>
  </Pressable>
);

const OwnerAppointmentsDetailsScreen = ({ navigation, route }) => {
  const appointment = route.params?.appointment;

  const [activeModal, setActiveModal] = useState(null);
  const [newDate, setNewDate] = useState('');
  const [newTime, setNewTime] = useState('');
  const [reason, setReason] = useState('');

  if (!appointment) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.header}>
          <Pressable onPress={() => navigation.goBack()} style={touch(styles.backButton)}>
            <Ionicons name="arrow-back" size={21} color={Colors.text} />
          </Pressable>
          <Text style={styles.headerTitle}>Appointment Details</Text>
        </View>

        <View style={styles.missingState}>
          <Ionicons
            name="alert-circle-outline"
            size={35}
            color={Colors.textMuted}
          />
          <Text style={styles.missingTitle}>Appointment unavailable</Text>
          <Text style={styles.missingDescription}>
            No appointment details were provided for this screen.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const appointmentDate =
    appointment.date || appointment.dateTime || appointment.startAt;

  const appointmentTime =
    appointment.startTime || appointment.dateTime || appointment.startAt;

  const chairName =
    appointment.chair?.name || appointment.chairName || 'Not assigned';

  const customerPhone =
    appointment.customer?.phone || appointment.customerPhone || 'Not provided';

  const handleReschedule = () => {
    if (!newDate.trim() || !newTime.trim()) {
      Alert.alert('Missing details', 'Enter the new date and time first.');
      return;
    }

    Alert.alert(
      'Reschedule not connected',
      'Your reschedule details are ready, but saving changes will be available when the appointment API is connected.',
      [{ text: 'OK', onPress: () => setActiveModal(null) }]
    );
  };

  const handleCancel = () => {
    Alert.alert(
      'Cancellation not connected',
      'The cancellation action will be available when the appointment API is connected.',
      [{ text: 'OK', onPress: () => setActiveModal(null) }]
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => navigation.goBack()} style={touch(styles.backButton)}>
          <Ionicons name="arrow-back" size={21} color={Colors.text} />
        </Pressable>

        <Text style={styles.headerTitle}>Appointment Details</Text>

        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
      >
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <Text style={styles.eyebrow}>BOOKING REFERENCE</Text>
            <AppointmentStatus status={appointment.status} />
          </View>

          <Text style={styles.bookingReference}>
            {appointment.appointmentCode ||
              appointment.bookingCode ||
              appointment._id ||
              appointment.id ||
              'Reference unavailable'}
          </Text>

          <Text style={styles.heroCustomer}>{getCustomerName(appointment)}</Text>
          <Text style={styles.heroService}>{getServiceName(appointment)}</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Appointment information</Text>

          <View style={styles.detailsCard}>
            <DetailRow
              icon="calendar-outline"
              label="Date"
              value={formatDate(appointmentDate)}
            />
            <View style={styles.rowDivider} />

            <DetailRow
              icon="time-outline"
              label="Time"
              value={formatTime(appointmentTime)}
            />
            <View style={styles.rowDivider} />

            <DetailRow
              icon="person-outline"
              label="Assigned barber"
              value={getBarberName(appointment)}
            />
            <View style={styles.rowDivider} />

            <DetailRow
              icon="grid-outline"
              label="Chair"
              value={chairName}
            />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Customer information</Text>

          <View style={styles.detailsCard}>
            <DetailRow
              icon="person-circle-outline"
              label="Customer"
              value={getCustomerName(appointment)}
            />
            <View style={styles.rowDivider} />

            <DetailRow
              icon="call-outline"
              label="Phone"
              value={customerPhone}
            />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Payment summary</Text>

          <View style={styles.detailsCard}>
            <DetailRow
              icon="cash-outline"
              label="Total amount"
              value={
                appointment.totalAmount != null
                  ? `Rs. ${appointment.totalAmount}`
                  : appointment.amount != null
                    ? `Rs. ${appointment.amount}`
                    : 'Not provided'
              }
            />

            {appointment.paymentStatus ? (
              <>
                <View style={styles.rowDivider} />
                <DetailRow
                  icon="card-outline"
                  label="Payment status"
                  value={appointment.paymentStatus}
                />
              </>
            ) : null}
          </View>
        </View>

        <View style={styles.actionsSection}>
          <ActionButton
            title="Reschedule"
            icon="calendar-outline"
            onPress={() => setActiveModal('reschedule')}
            variant="outline"
          />

          <ActionButton
            title="Cancel Appointment"
            icon="close-circle-outline"
            onPress={() => setActiveModal('cancel')}
            variant="danger"
          />
        </View>
      </ScrollView>

      {/* Reschedule Modal */}
      <Modal
        visible={activeModal === 'reschedule'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveModal(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Reschedule appointment</Text>
                <Text style={styles.modalSubtitle}>
                  Enter the requested date and time
                </Text>
              </View>

              <Pressable
                onPress={() => setActiveModal(null)}
                style={touch(styles.modalClose)}
              >
                <Ionicons name="close" size={20} color={Colors.text} />
              </Pressable>
            </View>

            <Text style={styles.inputLabel}>New date</Text>
            <TextInput
              value={newDate}
              onChangeText={setNewDate}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={Colors.textMuted}
              style={styles.modalInput}
              autoCapitalize="none"
            />

            <Text style={styles.inputLabel}>New time</Text>
            <TextInput
              value={newTime}
              onChangeText={setNewTime}
              placeholder="e.g. 14:30"
              placeholderTextColor={Colors.textMuted}
              style={styles.modalInput}
              autoCapitalize="none"
            />

            <Text style={styles.inputHint}>
              Use 24-hour time. Date and time selection controls can be added when the scheduling contract is finalized.
            </Text>

            <Pressable
              onPress={handleReschedule}
              style={touch(styles.modalPrimaryButton)}
            >
              <Text style={styles.modalPrimaryText}>Continue</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Cancellation Modal */}
      <Modal
        visible={activeModal === 'cancel'}
        transparent
        animationType="fade"
        onRequestClose={() => setActiveModal(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.cancelModalCard}>
            <View style={styles.cancelIcon}>
              <Ionicons
                name="alert-circle-outline"
                size={27}
                color={Colors.error}
              />
            </View>

            <Text style={styles.cancelTitle}>Cancel appointment?</Text>
            <Text style={styles.cancelDescription}>
              Are you sure you want to cancel this appointment? This action will require confirmation from the booking service.
            </Text>

            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder="Cancellation reason (optional)"
              placeholderTextColor={Colors.textMuted}
              style={[styles.modalInput, styles.reasonInput]}
              multiline
            />

            <Pressable
              onPress={handleCancel}
              style={touch(styles.cancelConfirmButton)}
            >
              <Text style={styles.cancelConfirmText}>Continue</Text>
            </Pressable>

            <Pressable
              onPress={() => setActiveModal(null)}
              style={touch(styles.cancelDismissButton)}
            >
              <Text style={styles.cancelDismissText}>Keep appointment</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: { flex: 1, ...ui.canvas },
  header: {
    height: 62,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 17,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: Colors.text,
    fontSize: 16,
    fontWeight: '700',
    marginLeft: 12,
  },
  headerSpacer: {
    flex: 1,
  },
  content: {
    padding: 17,
    paddingBottom: 35,
  },
  heroCard: { borderRadius: 17, padding: 18, ...ui.glass },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrow: {
    color: Colors.textMuted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.3,
  },
  bookingReference: {
    color: Colors.accent,
    fontSize: 11,
    marginTop: 13,
  },
  heroCustomer: {
    color: Colors.white,
    fontSize: 22,
    fontWeight: '700',
    marginTop: 13,
  },
  heroService: {
    color: Colors.textMuted,
    fontSize: 12,
    marginTop: 5,
  },
  section: {
    marginTop: 23,
  },
  sectionTitle: {
    color: Colors.text,
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 11,
  },
  detailsCard: { borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 14, ...ui.card },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
  },
  detailIcon: {
    width: 35,
    height: 35,
    borderRadius: 11,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailTextContainer: {
    flex: 1,
    marginLeft: 11,
  },
  detailLabel: {
    color: Colors.textMuted,
    fontSize: 10,
  },
  detailValue: {
    color: Colors.text,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
  },
  rowDivider: {
    height: 1,
    backgroundColor: Colors.background,
  },
  actionsSection: {
    gap: 10,
    marginTop: 25,
  },
  actionButton: { flexDirection: 'row', gap: 8, ...ui.action },
  actionButtonText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  outlineButton: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: ui.radius.pill,
    minHeight: ui.minTouchSize,
    justifyContent: "center",
  },
  outlineButtonText: {
    color: Colors.text,
  },
  dangerButton: {
    backgroundColor: '#FCE8E6',
    borderRadius: ui.radius.pill,
    minHeight: ui.minTouchSize,
    justifyContent: "center",
  },
  dangerButtonText: {
    color: Colors.error,
  },
  missingState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 30,
  },
  missingTitle: {
    color: Colors.text,
    fontSize: 15,
    fontWeight: '700',
    marginTop: 12,
  },
  missingDescription: {
    color: Colors.textMuted,
    fontSize: 11,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 17,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.48)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 21,
    paddingBottom: 30,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 22,
  },
  modalTitle: {
    color: Colors.text,
    fontSize: 17,
    fontWeight: '700',
  },
  modalSubtitle: {
    color: Colors.textMuted,
    fontSize: 11,
    marginTop: 4,
  },
  modalClose: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputLabel: {
    color: Colors.text,
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 7,
    marginTop: 12,
  },
  modalInput: { paddingHorizontal: 13, color: Colors.text, fontSize: 12, ...ui.field },
  inputHint: {
    color: Colors.textMuted,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 9,
  },
  modalPrimaryButton: { height: 48, marginTop: 20, ...ui.action },
  modalPrimaryText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  cancelModalCard: { margin: 20, padding: 21, alignItems: 'center', ...ui.card },
  cancelIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    backgroundColor: '#FCE8E6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelTitle: {
    color: Colors.text,
    fontSize: 17,
    fontWeight: '700',
    marginTop: 14,
  },
  cancelDescription: {
    color: Colors.textSecondary,
    fontSize: 11,
    lineHeight: 17,
    textAlign: 'center',
    marginTop: 7,
  },
  reasonInput: {
    width: '100%',
    minHeight: 75,
    textAlignVertical: 'top',
    paddingTop: 12,
    marginTop: 17,
  },
  cancelConfirmButton: {
    width: '100%',
    height: 47,
    backgroundColor: Colors.error,
    alignItems: 'center',
    marginTop: 17,
    borderRadius: ui.radius.pill,
    minHeight: ui.minTouchSize,
    justifyContent: "center",
  },
  cancelConfirmText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  cancelDismissButton: {
    paddingVertical: 13,
  },
  cancelDismissText: {
    color: Colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
});

export default OwnerAppointmentsDetailsScreen;
