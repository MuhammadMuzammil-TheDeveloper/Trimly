import { ui, touch } from '../../theme/luxury';
import React, { useEffect, useState } from 'react';
import { Modal, View, Text, TextInput, Pressable, TouchableOpacity, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../constants/Colors';
import useBarberStore from '../../store/useBarberStore';
import { karachiTime, time12 } from '../../utils/bookingUtils';
import { toast } from '../../utils/toast';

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

  const left = todayBreaks ? Math.max(0, todayBreaks.limitMinutes - todayBreaks.usedMinutes) : 0;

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
      toast.success('Your break has been saved.');
      onClose();
    } else {
      setError(result.error);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={touch(styles.backdrop)} onPress={close} />

        <View style={styles.sheet}>
          <View style={styles.top}>
            <View style={styles.handle} />
            <View style={styles.header}>
              <View style={styles.grow}>
                <Text style={styles.title} accessibilityRole="header">Take a break</Text>
                <Text style={styles.topNote}>
                  {todayBreaks
                    ? `${left} of ${todayBreaks.limitMinutes} minutes remaining today.`
                    : todayBreaksError || 'Pick how long you need. Your daily break time is limited.'}
                </Text>
              </View>
              <TouchableOpacity style={styles.closeButton} onPress={close} hitSlop={10}
                accessibilityRole="button" accessibilityLabel="Close">
                <Ionicons name="close" size={20} color={ui.c.onChrome} />
              </TouchableOpacity>
            </View>
            {todayBreaks?.limitMinutes > 0 && (
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${Math.min(100, (left / todayBreaks.limitMinutes) * 100)}%` }]} />
              </View>
            )}

          </View>

          <ScrollView style={styles.form} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {!!todayBreaksError && <TouchableOpacity onPress={fetchTodayBreaks}>
              <Text style={styles.error}>Retry loading breaks</Text>
            </TouchableOpacity>}
            {listed.map((item) => (
              <View key={item._id} style={styles.listRow}>
                <Ionicons name="cafe-outline" size={18} color={ui.c.goldOnCard} />
                <View style={styles.grow}>
                  <Text style={styles.listTime}>{time12(item.startTime)} to {time12(item.endTime)}</Text>
                  <Text style={styles.muted}>{item.reason}</Text>
                </View>
                <TouchableOpacity style={styles.endButton} disabled={breakLoading} onPress={() => remove(item)} hitSlop={8}>
                  <Text style={styles.endText}>{item.status === 'ACTIVE' ? 'End now' : 'Cancel'}</Text>
                </TouchableOpacity>
              </View>
            ))}

            <Text style={styles.label}>Duration (minutes)</Text>
            <View style={styles.chips}>
              {DURATIONS.map((m) => (
                <TouchableOpacity key={m} style={[styles.chip, styles.chipEven, minutes === String(m) && styles.chipOn]}
                  onPress={() => setMinutes(String(m))} accessibilityRole="button" accessibilityLabel={`${m} minutes`}>
                  <Text style={[styles.chipText, minutes === String(m) && styles.chipTextOn]}>{m}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput style={styles.input} value={minutes} onChangeText={setMinutes}
              placeholder="Or type minutes (15 to 60)" placeholderTextColor={Colors.textMuted}
              keyboardType="number-pad" maxLength={2} accessibilityLabel="Minutes" />

            <Text style={styles.label}>Reason</Text>
            <View style={styles.chips}>
              {REASONS.map((r) => (
                <TouchableOpacity key={r} style={[styles.chip, styles.chipEven, reason === r && styles.chipOn]}
                  onPress={() => setReason(r)} accessibilityRole="button">
                  <Text style={[styles.chipText, reason === r && styles.chipTextOn]}>{r}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput style={styles.input} value={reason} onChangeText={setReason} placeholder="Or type your own"
              placeholderTextColor={Colors.textMuted} maxLength={100} accessibilityLabel="Reason" />

            <Text style={styles.label}>Start later today (optional)</Text>
            <TextInput style={styles.input} value={start} onChangeText={setStart} placeholder="HH:MM, e.g. 15:30"
              placeholderTextColor={Colors.textMuted} keyboardType="numbers-and-punctuation" maxLength={5}
              accessibilityLabel="Start time" />
          </ScrollView>

          {/* Kept in reach while the form scrolls. */}
          <View style={styles.footer}>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <TouchableOpacity style={[styles.button, (breakLoading || !todayBreaks) && styles.off]} onPress={submit}
            disabled={breakLoading || !todayBreaks}>
            {breakLoading ? <ActivityIndicator color={Colors.accent} />
              : <Text style={styles.buttonText}>{start.trim() ? 'Schedule' : 'Start'} {minutes} minute break</Text>}
          </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: ui.c.photoShade, opacity: 0.7 },
  // A charcoal head over a warm body, like the barber's other screens.
  sheet: { maxHeight: '90%', overflow: 'hidden', ...ui.sheet },
  top: { backgroundColor: Colors.hero, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 16 },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.heroLine, marginBottom: 14 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  grow: { flex: 1 },
  title: { color: ui.c.onChrome, fontSize: 20, fontWeight: '800', letterSpacing: 0.2 },
  muted: { color: ui.c.onCardMuted, fontSize: 13, fontWeight: '600', marginTop: 2 },
  topNote: { color: ui.c.onChromeMuted, fontSize: 13, lineHeight: 18, fontWeight: '600', marginTop: 4 },
  closeButton: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    backgroundColor: Colors.heroRaised },
  // How much of today's break time is still free.
  track: { height: 6, borderRadius: 3, marginTop: 12, overflow: 'hidden', backgroundColor: Colors.heroRaised },
  fill: { height: 6, borderRadius: 3, backgroundColor: Colors.accent },

  form: { flexGrow: 0, paddingHorizontal: 20 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14, padding: 12, borderRadius: 14,
    borderWidth: 1, borderColor: Colors.accent, backgroundColor: Colors.goldTint },
  listTime: { color: Colors.text, fontSize: 14, fontWeight: '800' },
  endButton: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: ui.c.error },
  endText: { color: ui.c.onError, fontSize: 12, fontWeight: '800' },

  label: { color: Colors.hero, fontSize: 14, fontWeight: '800', marginTop: 18, marginBottom: 8 },
  chips: { flexDirection: 'row', gap: 8 },
  chip: { minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1,
    borderColor: Colors.goldLine, backgroundColor: Colors.surface },
  chipEven: { flex: 1 },
  chipOn: { backgroundColor: Colors.hero, borderColor: Colors.hero },
  chipText: { color: Colors.hero, fontSize: 14, fontWeight: '700' },
  chipTextOn: { color: Colors.accent, fontWeight: '800' },
  input: { marginTop: 8, paddingHorizontal: 14, paddingVertical: 9, color: Colors.text, fontSize: 14, fontWeight: '600', ...ui.field,
    backgroundColor: Colors.surface, borderColor: Colors.goldLine, borderWidth: 1 },
  footer: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 20 },
  error: { color: ui.c.onError, fontSize: 12, marginTop: 10 },
  button: { minHeight: 48, marginTop: 10, ...ui.action, backgroundColor: Colors.hero },
  buttonText: { color: Colors.accent, fontSize: 15, fontWeight: '800', letterSpacing: 0.3 },
  off: { opacity: 0.5 },
});
