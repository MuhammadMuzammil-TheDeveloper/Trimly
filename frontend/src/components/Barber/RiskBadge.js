import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../constants/Colors';
import { riskView } from '../../utils/noShowRisk';

const TONES = {
  low: { color: Colors.success, background: '#E5F2EA' },
  medium: { color: '#9A6516', background: '#F8EDD8' },
  high: { color: Colors.error, background: '#F9E3E3' },
  new: { color: Colors.textSecondary, background: Colors.surfaceSecondary },
};

// P4-38: barber-only. Shows the server's no-show risk; tapping explains it.
export default function RiskBadge({ booking, status, style }) {
  const [open, setOpen] = useState(false);
  const view = riskView(booking, status);
  if (!view) return null;
  const tone = TONES[view.tone];
  const text = view.score === null ? view.label : `${view.label} · ${view.score}/100`;

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={[styles.badge, { backgroundColor: tone.background }, style]}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`${text}. Show details`}
      >
        <Ionicons name={view.tone === 'new' ? 'person-add-outline' : 'pulse-outline'} size={13} color={tone.color} />
        <Text style={[styles.badgeText, { color: tone.color }]} numberOfLines={1}>{text}</Text>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <Text style={styles.title}>{text}</Text>
            {view.lines.length ? view.lines.map(line => (
              <View key={line} style={styles.line}>
                <View style={[styles.dot, { backgroundColor: tone.color }]} />
                <Text style={styles.lineText}>{line}</Text>
              </View>
            )) : (
              <Text style={styles.lineText}>This customer has no finished bookings yet.</Text>
            )}
            <Text style={styles.note}>
              Based on the customer's bookings at all salons. It is only a guide and does not change this booking.
            </Text>
            <Pressable style={styles.close} onPress={() => setOpen(false)} accessibilityRole="button">
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  badge: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5,
    paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, maxWidth: '100%' },
  badgeText: { fontSize: 12, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: Colors.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 28 },
  title: { fontSize: 17, fontWeight: '800', color: Colors.text, marginBottom: 12 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  lineText: { flex: 1, fontSize: 14, color: Colors.text, lineHeight: 20 },
  note: { fontSize: 12, color: Colors.textSecondary, lineHeight: 18, marginTop: 8 },
  close: { marginTop: 16, minHeight: 46, borderRadius: 14, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: Colors.textLight, fontWeight: '700', fontSize: 15 },
});
