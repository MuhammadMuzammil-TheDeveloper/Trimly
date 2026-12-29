import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { bk, press } from '../../../constants/bookingTheme';

export const BOOKING_STEPS = ['Service', 'Barber', 'Time', 'Review'];

// Back button, the screen's one question and where it sits in the four booking steps.
export default function BookingHeader({ title, step, onBack, disabled }) {
  return (
    <SafeAreaView edges={['top']} style={styles.header}>
      <View style={styles.row}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" style={press(styles.back)}
          onPress={onBack} disabled={disabled}>
          <Ionicons name="arrow-back" size={23} color={bk.c.text} />
        </Pressable>
        <Text style={styles.title} accessibilityRole="header">{title}</Text>
      </View>
      {!!step && (
        <View style={styles.steps} accessible
          accessibilityLabel={`Step ${step} of ${BOOKING_STEPS.length}: ${BOOKING_STEPS[step - 1]}`}>
          {BOOKING_STEPS.map((name, index) => (
            <View key={name} style={styles.step}>
              <View style={[styles.bar, index < step && styles.barDone]} />
              <Text style={[styles.stepName, index === step - 1 && styles.stepNow]} maxFontSizeMultiplier={1.3}>{name}</Text>
            </View>
          ))}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { backgroundColor: bk.c.background, paddingHorizontal: bk.spacing.sm,
    borderBottomWidth: 1, borderColor: bk.c.border, paddingBottom: bk.spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: bk.spacing.xs },
  back: { width: bk.minTouchSize, height: bk.minTouchSize, alignItems: 'center', justifyContent: 'center' },
  title: { ...bk.heading, flex: 1 },
  steps: { flexDirection: 'row', gap: bk.spacing.xs, paddingHorizontal: bk.spacing.sm, paddingTop: bk.spacing.xs },
  step: { flex: 1, gap: bk.spacing.xs },
  bar: { height: 3, borderRadius: 2, backgroundColor: bk.c.border },
  barDone: { backgroundColor: bk.c.gold },
  stepName: bk.muted,
  stepNow: { color: bk.c.goldSoft, fontWeight: '700' },
});
