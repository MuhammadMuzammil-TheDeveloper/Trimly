import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Colors from '../../constants/Colors';

const TONES = {
  low: { color: Colors.success, background: '#E5F2EA' },
  medium: { color: '#9A6516', background: '#F8EDD8' },
  high: { color: Colors.error, background: '#F9E3E3' },
};

// P4-37: a compact row above the time grid. Tapping a time uses the grid's own
// select handler, so booking rules are unchanged.
export default function SuggestedTimes({ view, loading, error, onRetry, selected, onSelect }) {
  if (loading) {
    return (
      <View style={styles.inline}>
        <ActivityIndicator size="small" color={Colors.secondary} />
        <Text style={styles.muted}>Finding quieter times…</Text>
      </View>
    );
  }
  if (error) {
    return (
      <Pressable accessibilityRole="button" onPress={onRetry} style={styles.inline} hitSlop={6}>
        <Text style={styles.muted}>Suggested times are unavailable. Tap to retry.</Text>
      </Pressable>
    );
  }
  if (!view) return null;

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{view.title}</Text>
      <Text style={styles.subtitle}>{view.subtitle}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.list}>
        {view.items.map(item => {
          const active = selected?.startTime === item.startTime && selected?.endTime === item.endTime;
          const tone = TONES[item.tone];
          return (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${item.startTime} to ${item.endTime}${item.level ? ', ' + item.level : ''}. ${item.why}`}
              onPress={() => onSelect(item.slot)}
              style={[styles.card, active && styles.cardActive]}
            >
              <Text style={[styles.time, active && styles.timeActive]}>{item.startTime}</Text>
              <Text style={[styles.until, active && styles.untilActive]}>until {item.endTime}</Text>
              {tone && (
                <View style={[styles.badge, { backgroundColor: tone.background }]}>
                  <Text style={[styles.badgeText, { color: tone.color }]}>{item.level}</Text>
                </View>
              )}
              {!!item.why && (
                <Text style={[styles.why, active && styles.untilActive]} numberOfLines={3}>{item.why}</Text>
              )}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 14 },
  title: { fontSize: 15, fontWeight: '800', color: Colors.text },
  subtitle: { fontSize: 12, color: Colors.textSecondary, marginTop: 2, marginBottom: 10 },
  list: { gap: 10, paddingRight: 4 },
  card: { width: 148, minHeight: 92, padding: 12, borderRadius: 14, borderWidth: 1,
    borderColor: Colors.border, backgroundColor: Colors.surface },
  cardActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  time: { fontSize: 17, fontWeight: '800', color: Colors.text },
  timeActive: { color: Colors.accent },
  until: { fontSize: 12, color: Colors.textSecondary, marginTop: 1 },
  untilActive: { color: Colors.textLight },
  badge: { alignSelf: 'flex-start', marginTop: 8, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  badgeText: { fontSize: 11, fontWeight: '800' },
  why: { fontSize: 11, color: Colors.textSecondary, marginTop: 6, lineHeight: 15 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12, minHeight: 32 },
  muted: { fontSize: 12, color: Colors.textSecondary },
});
