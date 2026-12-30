import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../constants/Colors';
import { useThemedStyles } from '../../theme/useTheme';

// The rows of the barber's profile, drawn like the rows of the customer's profile.
export function RowGroup({ title, children }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View>
      <Text style={styles.heading} accessibilityRole="header">{title}</Text>
      <View style={styles.group}>{children}</View>
    </View>
  );
}

// Something about the barber: an icon says what it is, so no field label is needed.
export function InfoRow({ icon, label, value, detail }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.row} accessible accessibilityLabel={[label, value, detail].filter(Boolean).join(', ')}>
      <View style={styles.badge}><Ionicons name={icon} size={17} color={styles.badgeIcon.color} /></View>
      <View style={styles.text}>
        <Text style={styles.value} selectable>{value}</Text>
        {!!detail && <Text style={styles.detail}>{detail}</Text>}
      </View>
    </View>
  );
}

export function MenuRow({ icon, title, note, danger, onPress }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Pressable style={({ pressed }) => [styles.row, pressed && styles.pressed]} onPress={onPress}
      accessibilityRole="button" accessibilityLabel={title}>
      <View style={[styles.badge, danger && styles.dangerBadge]}>
        <Ionicons name={icon} size={17} color={danger ? styles.dangerIcon.color : styles.badgeIcon.color} />
      </View>
      <Text style={[styles.title, danger && styles.danger]}>{title}</Text>
      {!!note && <Text style={styles.detail}>{note}</Text>}
      {!danger && <Ionicons name="chevron-forward" size={16} color={styles.icon.color} />}
    </Pressable>
  );
}

function makeStyles({ colors: c, typography: t, spacing: p, radius: r, luxury: l }) {
  return {
    heading: { ...t.label, fontSize: 15, fontWeight: '800', color: c.onCard, marginBottom: p.sm },
    group: { ...l.panel, backgroundColor: l.paper, borderRadius: r.card, overflow: 'hidden' },
    row: { flexDirection: 'row', alignItems: 'center', gap: p.md, minHeight: 52, paddingHorizontal: p.lg,
      paddingVertical: p.md },
    text: { flex: 1 },
    value: { ...t.label, fontSize: 14, fontWeight: '700', color: c.onCard },
    title: { ...t.label, fontSize: 14, fontWeight: '700', flex: 1, color: c.onCard },
    detail: { ...t.caption, fontSize: 12, color: c.onCardMuted },
    icon: { color: c.goldOnCard },
    badge: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center',
      backgroundColor: Colors.hero },
    badgeIcon: { color: l.gold },
    dangerBadge: { backgroundColor: '#8E1F1F' },
    danger: { color: '#8E1F1F' },
    dangerIcon: { color: c.onChrome },
    pressed: { opacity: 0.68 },
  };
}
