import React, { useState } from 'react';
import { Modal, View, Text, TextInput, Pressable, TouchableOpacity, ActivityIndicator, KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../constants/Colors';
import useBarberStore from '../../store/useBarberStore';

const DURATIONS = [10, 15, 20, 30, 45, 60];
const REASONS = ['Prayer', 'Lunch', 'Rest'];

export default function BreakModal({ visible, onClose }) {
  const { startBreak, breakLoading } = useBarberStore();
  const [minutes, setMinutes] = useState(20);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const close = () => {
    setError('');
    onClose();
  };

  const submit = async () => {
    setError('');
    const result = await startBreak(minutes, reason.trim() || 'Break');

    if (result.success) {
      setReason('');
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
          <Text style={styles.title}>Take a break</Text>
          <Text style={styles.muted}>Pick how long you need. Your daily break time is limited.</Text>

          <Text style={styles.label}>Duration</Text>
          <View style={styles.chips}>
            {DURATIONS.map((m) => (
              <TouchableOpacity key={m} style={[styles.chip, minutes === m && styles.chipOn]} onPress={() => setMinutes(m)}>
                <Text style={[styles.chipText, minutes === m && styles.chipTextOn]}>{m} min</Text>
              </TouchableOpacity>
            ))}
          </View>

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
            maxLength={60}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <TouchableOpacity style={[styles.button, breakLoading && { opacity: 0.6 }]} onPress={submit} disabled={breakLoading}>
            {breakLoading ? <ActivityIndicator color={Colors.primary} /> : <Text style={styles.buttonText}>Start {minutes} minute break</Text>}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { backgroundColor: Colors.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 32 },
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
  input: { marginTop: 10, borderWidth: 1, borderColor: Colors.border, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11, color: Colors.text, fontSize: 14, backgroundColor: Colors.background },
  error: { color: '#B33A3A', fontSize: 12, marginTop: 12 },
  button: { backgroundColor: Colors.primary, borderRadius: 12, paddingVertical: 15, alignItems: 'center', marginTop: 22 },
  buttonText: { color: Colors.accent, fontSize: 14, fontWeight: '800' },
});