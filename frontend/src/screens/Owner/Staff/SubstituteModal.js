import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../../constants/Colors';
import staff, { staffDate } from '../../../services/ownerStaffService';
import useSalonForm from '../../../hooks/useSalonForm';
import { useStaffRead, useStaffWrite } from './useOwnerStaff';

export default function SubstituteModal({ scope, booking, close, refresh }) {
  const load = useCallback(() => staff.options(scope, booking), [scope, booking]);
  const { data, error, loading } = useStaffRead(scope, load);
  const [selectedId, setSelectedId] = useState('');
  const [reason, setReason] = useState('');
  const action = useStaffWrite(scope);
  const option = data?.find(row => row.barberProfileId === selectedId && row.available === true);
  const locked = action.busy || action.uncertain;
  const ready = !!data && !locked && reason.trim().length >= 3 && Number.isFinite(booking.depositAmount);
  const dismiss = () => {
    if (!action.busy) (action.uncertain || error ? refresh : close)();
  };
  useSalonForm({ dirty: !!(selectedId || reason), busy: action.busy, close: dismiss });
  const confirm = choice => {
    if (!ready || choice === undefined) return;
    const label = choice ? 'Assign to ' + choice.name : 'Cancel booking';
    const terms = choice ? 'The time and deposit stay the same.' :
      'The salon will cancel this visit and record a full deposit refund of Rs ' + booking.depositAmount + '.';
    const send = action.prepare(current => staff.resolve(scope, booking, choice, reason, current), result => {
      refresh();
      if (choice) Alert.alert('Barber assigned', choice.name + ' will take this booking.');
      else Alert.alert('Booking cancelled', 'Deposit refund recorded · Rs ' + result.refundedAmount);
    });
    Alert.alert(label + '?', (booking.customerName || 'Customer') + ' · ' + staffDate(booking.bookingDate) +
      ' at ' + booking.startTime + '\n' + terms, [
      { text: 'Go back', style: 'cancel' },
      { text: label, style: choice ? 'default' : 'destructive', onPress: send },
    ]);
  };
  return (
    <Modal transparent visible onRequestClose={dismiss} animationType="slide">
      <KeyboardAvoidingView style={styles.shade} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.sheet}>
          <View style={styles.row}>
            <Text style={[styles.title, styles.grow]}>Manage booking</Text>
            <Pressable accessibilityLabel="Close" hitSlop={10} disabled={action.busy} onPress={dismiss}>
              <Ionicons name="close" size={24} color={Colors.text} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            <Text style={styles.muted}>{booking.customerName || 'Customer'} · {staffDate(booking.bookingDate)} · {booking.startTime} – {booking.endTime}</Text>
            {loading && <ActivityIndicator color={Colors.secondary} />}
            {!!error && <Text style={styles.danger}>{error}</Text>}
            {!!data && <>
              <Text style={styles.label}>Choose another barber</Text>
              {!data.some(row => row.available === true) && <Text style={styles.muted}>No other barber is free at this time.</Text>}
              {data.map(row => {
                const selected = row === option;
                const disabled = row.available !== true || locked;
                return (
                  <Pressable key={row.barberProfileId} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled }}
                    disabled={disabled} style={[styles.row, styles.person, selected && styles.selected]}
                    onPress={() => { setSelectedId(row.barberProfileId); action.clearError(); }}>
                    <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={20}
                      color={disabled ? Colors.textMuted : Colors.primary} />
                    <View style={styles.grow}>
                      <Text style={styles.label}>{row.name || 'Barber'}</Text>
                      <Text style={styles.muted}>{row.available === true
                        ? (Array.isArray(row.why) && row.why.join(' · ')) || 'Available'
                        : row.reason || 'Unavailable'}</Text>
                    </View>
                  </Pressable>
                );
              })}
              <Text style={styles.label}>Reason for the customer</Text>
              <TextInput style={styles.input} multiline maxLength={500} editable={!locked} value={reason}
                placeholder="At least 3 characters" onChangeText={value => { setReason(value); action.clearError(); }} />
              {!Number.isFinite(booking.depositAmount) && <Text style={styles.danger}>Deposit unavailable. Refresh this booking.</Text>}
              {!!action.error && <Text style={styles.danger}>{action.error}</Text>}
              {!action.uncertain && <>
                <Pressable disabled={!ready || !option} style={[styles.primary, (!ready || !option) && styles.dim]}
                  onPress={() => confirm(option)}>
                  <Text style={styles.white}>{action.busy ? 'Checking…' : 'Assign substitute'}</Text>
                </Pressable>
                <Pressable disabled={!ready} style={[styles.cancel, !ready && styles.dim]} onPress={() => confirm(null)}>
                  <Text style={styles.danger}>Cancel booking and refund deposit</Text>
                </Pressable>
              </>}
            </>}
            {!action.busy && (!!error || !!action.error) && <Pressable style={styles.primary} onPress={refresh}>
              <Text style={styles.white}>Refresh bookings</Text>
            </Pressable>}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  shade: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { maxHeight: '90%', padding: 20, backgroundColor: Colors.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  grow: { flex: 1 },
  title: { fontSize: 20, color: Colors.text, fontWeight: '700' },
  body: { gap: 12, paddingBottom: 28 },
  label: { color: Colors.text, fontWeight: '600', fontSize: 15 },
  muted: { color: Colors.textSecondary, lineHeight: 19, fontSize: 13 },
  person: { borderWidth: 1, borderColor: Colors.border, borderRadius: 12, padding: 12 },
  selected: { borderColor: Colors.secondary, backgroundColor: Colors.background },
  input: { backgroundColor: Colors.background, padding: 12, borderRadius: 10, minHeight: 62, color: Colors.text },
  primary: { backgroundColor: Colors.primary, padding: 15, alignItems: 'center', borderRadius: 12 },
  cancel: { alignItems: 'center', paddingVertical: 13 },
  danger: { color: Colors.error, fontWeight: '600' },
  white: { color: Colors.white, fontWeight: '700' },
  dim: { opacity: 0.5 },
});
