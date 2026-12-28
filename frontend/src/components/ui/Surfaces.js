import React from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemedStyles } from '../../theme/useTheme';

// Put screen-specific actions and filters in the slots. Navigation stays with the screen.
export function ScreenHeader({ title, actions, children, insetTop = true }) {
  const s = useThemedStyles(styles);
  const { top } = useSafeAreaInsets();
  return (
    <View style={[s.header, insetTop && { paddingTop: top + s.header.paddingTop }]}>
      <View style={s.brandRow}>
        <Text style={s.brand}>trimly</Text>
        {!!title && <Text accessibilityRole="header" style={s.title}>{title}</Text>}
        {actions}
      </View>
      {children}
    </View>
  );
}

export function Card({ children, flush = false }) {
  const s = useThemedStyles(styles);
  return (
    <View style={s.shadow}>
      <View style={[s.card, !flush && s.padding]}>{children}</View>
    </View>
  );
}

// Use as tabBarIcon. React Navigation owns the hit target, label and unread badge.
export function TabIcon({ name, focused, size = 22, sliding = false }) {
  const s = useThemedStyles(styles);
  return (
    <View style={[s.icon, focused && !sliding && s.pill]} pointerEvents="none">
      <Ionicons name={focused ? name : name + '-outline'} size={size}
        color={focused && sliding ? s.brand.color : focused ? s.active.color : s.inactive.color} accessible={false} />
    </View>
  );
}

function styles({ colors: c, typography: t, spacing: p, radius, shadows, minTouchSize, luxury }) {
  const shape = { backgroundColor: c.card, borderRadius: radius.card };
  return {
    header: { ...luxury.glass, borderTopWidth: 0, borderBottomLeftRadius: 30, borderBottomRightRadius: 30,
      paddingHorizontal: p.lg, paddingTop: p.sm, paddingBottom: p.lg, gap: p.sm, zIndex: 1 },
    brandRow: { flexDirection: 'row', alignItems: 'center', minHeight: minTouchSize, gap: p.sm },
    brand: { ...t.heading, fontWeight: t.title.fontWeight, color: c.onChrome, flexShrink: 1 },
    title: { ...t.subheading, fontWeight: '500', color: c.onChrome, paddingStart: p.sm, flex: 1,
      borderStartWidth: 1, borderColor: c.onChromeMuted },
    shadow: { ...shape, ...shadows.card },
    card: { ...shape, overflow: 'hidden' },
    padding: { padding: p.lg },
    icon: { minWidth: minTouchSize, paddingVertical: p.xs, alignItems: 'center' },
    pill: { backgroundColor: c.selected, borderRadius: radius.pill },
    active: { color: c.onSelected },
    inactive: { color: c.onChromeMuted },
  };
}
