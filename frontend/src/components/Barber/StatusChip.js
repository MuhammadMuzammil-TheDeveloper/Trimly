import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../constants/Colors';

// Where the barber stands right now, from today's timeline and the active break.
const KINDS = {
  working: { icon: 'checkmark-circle', color: Colors.success },
  break: { icon: 'cafe', color: Colors.secondary },
  off: { icon: 'moon', color: Colors.textSecondary },
};

export default function StatusChip({ kind, text }) {
  const tone = KINDS[kind];
  if (!tone || !text) return null;
  return (
    <View style={styles.chip} accessible accessibilityRole="text" accessibilityLabel={text}>
      <Ionicons name={tone.icon} size={16} color={tone.color} />
      <Text style={styles.text} numberOfLines={1}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', maxWidth: '100%',
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20,
    backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border,
  },
  text: { color: Colors.text, fontSize: 13, fontWeight: '600', flexShrink: 1 },
});
