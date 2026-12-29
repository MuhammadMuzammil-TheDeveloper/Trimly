import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { bk } from '../../../constants/bookingTheme';

// One remembered choice in a booking summary. Nothing is drawn when the value is unknown.
export default function SummaryRow({ icon, label, value }) {
  if (!value) return null;
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label}: ${value}`}>
      <Ionicons name={icon} size={18} color={bk.c.gold} />
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: bk.spacing.md, paddingVertical: bk.spacing.sm },
  label: { ...bk.muted, width: 72 },
  value: { ...bk.label, flex: 1, textAlign: 'right' },
});
