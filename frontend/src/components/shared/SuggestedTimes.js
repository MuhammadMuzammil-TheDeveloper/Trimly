import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { bk, press } from '../../constants/bookingTheme';

const TONES = {
  low: { color: bk.c.onSuccess, background: bk.c.success },
  medium: { color: bk.c.onWarning, background: bk.c.warning },
  high: { color: bk.c.onError, background: bk.c.error },
};

// P4-37: a compact row above the time grid. Tapping a time uses the grid's own
// select handler, so booking rules are unchanged.
export default function SuggestedTimes({ view, loading, error, onRetry, selected, onSelect }) {
  if (loading) {
    return (
      <View style={styles.inline}>
        <ActivityIndicator size="small" color={bk.c.gold} />
        <Text style={styles.muted}>Finding quieter times…</Text>
      </View>
    );
  }
  if (error) {
    return (
      <Pressable accessibilityRole="button" onPress={onRetry} style={press(styles.inline)} hitSlop={6}>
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
              style={press([styles.card, active && styles.cardActive])}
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

const { c, spacing: p, radius: r } = bk;
const styles = StyleSheet.create({
  wrap: { marginBottom: p.md },
  title: bk.label,
  subtitle: { ...bk.muted, marginBottom: p.sm },
  list: { gap: p.sm, paddingRight: p.xs },
  card: { ...bk.card, width: 148, minHeight: 92, padding: p.md },
  cardActive: { backgroundColor: c.fill, borderColor: c.gold },
  time: bk.heading,
  timeActive: { color: c.onGold },
  until: bk.muted,
  untilActive: { color: c.onGold },
  badge: { alignSelf: 'flex-start', marginTop: p.sm, paddingHorizontal: p.sm, paddingVertical: 3, borderRadius: r.pill },
  badgeText: bk.type.caption,
  why: { ...bk.muted, marginTop: p.xs },
  inline: { flexDirection: 'row', alignItems: 'center', gap: p.sm, marginBottom: p.md, minHeight: bk.minTouchSize },
  muted: bk.muted,
});
