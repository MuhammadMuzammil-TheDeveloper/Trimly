import React, { useEffect, useState } from 'react';
import { Modal, View, Text, TextInput, Pressable, TouchableOpacity, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../constants/Colors';
import useBarberStore from '../../store/useBarberStore';
import { karachiTime, time12 } from '../../utils/bookingUtils';

const DURATIONS = [15, 20, 30, 45, 60];
const REASONS = ['Prayer', 'Lunch', 'Rest'];

// The server also applies the salon's own minimum and daily limit.
const problemWith = (minutes, reason, start) => {
  if (!/^\d+$/.test(minutes) || Number(minutes) < 15 || Number(minutes) > 60) {
    return 'Enter whole minutes from 15 to 60.';
  }
  if (reason.length < 3 || reason.length > 100) return 'Enter a reason of 3 to 100 characters.';
  if (start && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || start <= karachiTime())) {
    return 'Enter a later time today as HH:MM (24-hour), or leave it empty to start now.';
  }
  return '';
};

export default function BreakModal({ visible, onClose }) {
  const { startBreak, breakLoading, todayBreaks, todayBreaksError, fetchTodayBreaks, removeBreak } = useBarberStore();
  const [minutes, setMinutes] = useState('20');
  const [reason, setReason] = useState('');
  const [start, setStart] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    fetchTodayBreaks();
    const timer = setInterval(fetchTodayBreaks, 30000);
    return () => clearInterval(timer);
  }, [visible, fetchTodayBreaks]);

  const listed = (todayBreaks?.breaks || []).filter((b) => b.status !== 'ENDED');

  const remove = async (item) => {
    setError('');
    const result = await removeBreak(item);
    if (!result.success) setError(result.error);
  };

  const close = () => {
    if (breakLoading) return;
    setError('');
    onClose();
  };

  const submit = async () => {
    if (breakLoading || !todayBreaks) return;
    const problem = problemWith(minutes.trim(), reason.trim(), start.trim());
    setError(problem);
    if (problem) return;

    const result = await startBreak(Number(minutes), reason.trim(), start.trim() || undefined);

    if (result.success) {
      setReason('');
      setStart('');
      onClose();
    } else {
      setError(result.error);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={close} />

        <View style={styles.sheet}>
          <View style={styles.handle} />
          <TouchableOpacity style={styles.closeButton} onPress={close} hitSlop={10}>
            <Ionicons name="close" size={22} color={Colors.text} />
          </TouchableOpacity>
          <ScrollView keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>Take a break</Text>
          <Text style={styles.muted}>
            {todayBreaks
              ? `${Math.max(0, todayBreaks.limitMinutes - todayBreaks.usedMinutes)} of ${todayBreaks.limitMinutes} minutes remaining today.`
              : todayBreaksError || 'Pick how long you need. Your daily break time is limited.'}
          </Text>

          {!!todayBreaksError && <TouchableOpacity onPress={fetchTodayBreaks}>
            <Text style={styles.error}>Retry loading breaks</Text>
          </TouchableOpacity>}
          {listed.map((item) => (
            <View key={item._id} style={styles.listRow}>
              <Text style={styles.listText}>
                {time12(item.startTime)} to {time12(item.endTime)} · {item.reason}
              </Text>
              <TouchableOpacity disabled={breakLoading} onPress={() => remove(item)} hitSlop={8}>
                <Text style={styles.error}>{item.status === 'ACTIVE' ? 'End now' : 'Cancel'}</Text>
              </TouchableOpacity>
            </View>
          ))}

          <Text style={styles.label}>Duration</Text>
          <View style={styles.chips}>
            {DURATIONS.map((m) => (
              <TouchableOpacity key={m} style={[styles.chip, minutes === String(m) && styles.chipOn]} onPress={() => setMinutes(String(m))}>
                <Text style={[styles.chipText, minutes === String(m) && styles.chipTextOn]}>{m} min</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TextInput
            style={styles.input}
            value={minutes}
            onChangeText={setMinutes}
            placeholder="Or type minutes (15 to 60)"
            placeholderTextColor={Colors.textMuted}
            keyboardType="number-pad"
            maxLength={2}
          />

          <Text style={styles.label}>Reason</Text>
          <View style={styles.chips}>
            {REASONS.map((r) => (
              <TouchableOpacity key={r} style={[styles.chip, reason === r && styles.chipOn]} onPress={() => setReason(r)}>
                <Text style={[styles.chipText, reason === r && styles.chipTextOn]}>{r}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TextInput
            style={styles.input}
            value={reason}
            onChangeText={setReason}
            placeholder="Or type your own"
            placeholderTextColor={Colors.textMuted}
            maxLength={100}
          />

          <Text style={styles.label}>Start later today (optional)</Text>
          <TextInput
            style={styles.input}
            value={start}
            onChangeText={setStart}
            placeholder="HH:MM, e.g. 15:30"
            placeholderTextColor={Colors.textMuted}
            keyboardType="numbers-and-punctuation"
            maxLength={5}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <TouchableOpacity style={[styles.button, (breakLoading || !todayBreaks) && { opacity: 0.6 }]} onPress={submit} disabled={breakLoading || !todayBreaks}>
            {breakLoading ? <ActivityIndicator color={Colors.primary} /> : <Text style={styles.buttonText}>{start.trim() ? 'Schedule' : 'Start'} {minutes} minute break</Text>}
          </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { maxHeight: '90%', backgroundColor: Colors.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 32 },
  closeButton: { position: 'absolute', top: 14, right: 14, width: 32, height: 32, borderRadius: 16, backgroundColor: Colors.surfaceSecondary, alignItems: 'center', justifyContent: 'center' },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.border, marginBottom: 16 },
  title: { color: Colors.text, fontSize: 20, fontWeight: '700', fontFamily: 'serif' },
  muted: { color: Colors.textSecondary, fontSize: 12, marginTop: 4 },
  label: { color: Colors.text, fontSize: 14, fontWeight: '700', marginTop: 20, marginBottom: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10, backgroundColor: Colors.surfaceSecondary, borderWidth: 1, borderColor: Colors.border },
  chipOn: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  chipText: { color: Colors.text, fontSize: 13, fontWeight: '600' },
  chipTextOn: { color: Colors.primary, fontWeight: '800' },
  listRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 10 },
  listText: { flex: 1, color: Colors.text, fontSize: 13 },
  input: { marginTop: 10, borderWidth: 1, borderColor: Colors.border, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11, color: Colors.text, fontSize: 14, backgroundColor: Colors.background },
  error: { color: '#B33A3A', fontSize: 12, marginTop: 12 },
  button: { backgroundColor: Colors.primary, borderRadius: 12, paddingVertical: 15, alignItems: 'center', marginTop: 22 },
  buttonText: { color: Colors.accent, fontSize: 14, fontWeight: '800' },
});