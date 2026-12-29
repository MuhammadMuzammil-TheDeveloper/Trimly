import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { bk } from '../../../constants/bookingTheme';

// Where a booking stands: finished stages are ticked and the one being waited on is highlighted.
// `current` equal to the number of steps means everything is done.
export default function StatusSteps({ steps, current }) {
  return (
    <View style={styles.list} accessible
      accessibilityLabel={current >= steps.length ? `All steps done: ${steps.join(', ')}`
        : `Step ${current + 1} of ${steps.length}: ${steps[current]}`}>
      {steps.map((step, index) => {
        const done = index < current;
        const now = index === current;
        return (
          <View key={step} style={styles.row}>
            <Ionicons name={done ? 'checkmark-circle' : now ? 'radio-button-on' : 'ellipse-outline'} size={20}
              color={done || now ? bk.c.gold : bk.c.muted} />
            <Text style={[styles.text, done && styles.done, now && styles.now]}>{step}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { alignSelf: 'stretch', gap: bk.spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: bk.spacing.md },
  text: { ...bk.muted, flex: 1 },
  done: { color: bk.c.text },
  now: { ...bk.label, color: bk.c.goldSoft },
});
