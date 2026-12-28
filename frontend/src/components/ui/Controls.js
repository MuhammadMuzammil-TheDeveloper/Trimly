import React from 'react';
import { ActivityIndicator, Animated, Pressable, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, useThemedStyles } from '../../theme/useTheme';
import useMotionEnabled from '../../hooks/useMotionEnabled';

export function ActionButton({ label, onPress, loading = false, disabled = false, icon, inverse = false }) {
  const s = useThemedStyles(styles);
  const blocked = disabled || loading || !onPress;
  const text = inverse ? s.inverseText : s.actionText;
  const { motion } = useTheme();
  const animate = useMotionEnabled() && !blocked;
  const [scale] = React.useState(() => new Animated.Value(1));
  React.useEffect(() => {
    if (!animate) scale.setValue(1);
    return () => scale.stopAnimation();
  }, [animate, scale]);
  const move = toValue => {
    if (animate) Animated.timing(scale, {
      toValue, duration: motion.press, useNativeDriver: true,
    }).start();
  };
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled: blocked, busy: loading }}
      disabled={blocked} onPress={blocked ? undefined : onPress}
      onPressIn={() => move(0.97)} onPressOut={() => move(1)}
      style={({ pressed }) => blocked ? s.disabled : pressed && s.pressed}>
      <Animated.View style={[s.control, s.action, inverse && s.inverse, { transform: [{ scale }] }]}>
        {loading && <ActivityIndicator color={text.color} />}
        <Text style={text}>{label}</Text>
        {!loading && !!icon && <Ionicons name={icon} size={20} color={text.color} accessible={false} />}
      </Animated.View>
    </Pressable>
  );
}

// Controlled by the screen. Switching the same tab must not trigger another fetch.
export function SegmentedTabs({ options, value, onChange }) {
  const s = useThemedStyles(styles);
  return (
    <View accessibilityRole="tablist" style={s.track}>
      {options.map(({ key, label, disabled }) => {
        const selected = value === key;
        return (
          <Pressable key={key} accessibilityRole="tab" accessibilityLabel={label}
            accessibilityState={{ selected, disabled: !!disabled }} disabled={!!disabled}
            onPress={selected || disabled ? undefined : () => onChange(key)}
            style={({ pressed }) => [s.control, s.tab, selected && s.inverse,
              disabled ? s.disabled : pressed && s.pressed]}>
            <Text style={selected ? s.inverseText : s.tabText}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function SearchField({ value, onChangeText, placeholder, accessibilityLabel, inputRef, onSearch, onClear, showClear = !!value, ...input }) {
  const s = useThemedStyles(styles);
  return (
    <View style={s.search}>
      {onSearch ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Search" style={s.clear} onPress={onSearch}>
          <Ionicons name="search-outline" size={21} color={s.input.color} />
        </Pressable>
      ) : <Ionicons name="search-outline" style={s.leading} size={21} color={s.input.color} accessible={false} />}
      <TextInput ref={inputRef} returnKeyType="search" autoCorrect={false} {...input}
        style={s.input} value={value} onChangeText={onChangeText}
        placeholder={placeholder} placeholderTextColor={s.hint.color}
        accessibilityLabel={accessibilityLabel || placeholder || 'Search'} />
      {showClear && input.editable !== false && (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear search"
          style={s.clear} onPress={onClear || (() => onChangeText(''))}>
          <Ionicons name="close-circle" size={20} color={s.input.color} />
        </Pressable>
      )}
    </View>
  );
}

function styles({ colors: c, typography: t, spacing: p, radius, minTouchSize }) {
  const label = { ...t.label, flexShrink: 1, textAlign: 'center' };
  const center = { alignItems: 'center', justifyContent: 'center', minHeight: minTouchSize };
  return {
    control: { ...center, paddingVertical: p.sm, paddingHorizontal: p.md, borderRadius: radius.pill },
    action: { flexDirection: 'row', gap: p.sm, backgroundColor: c.action },
    actionText: { ...label, color: c.onAction },
    inverse: { backgroundColor: c.selected },
    inverseText: { ...label, color: c.onSelected },
    disabled: { opacity: 0.55 },
    pressed: { opacity: 0.8 },
    track: { flexDirection: 'row', backgroundColor: c.chrome, padding: p.xs, borderRadius: radius.pill,
      borderWidth: 1, borderColor: c.outline },
    tab: { flex: 1 },
    tabText: { ...label, color: c.onChromeMuted },
    hint: { color: c.onSurfaceMuted },
    search: { flexDirection: 'row', alignItems: 'center', gap: p.xs,
      borderRadius: radius.pill, borderWidth: 1, borderColor: c.outline, backgroundColor: c.surface },
    leading: { marginStart: p.lg, marginEnd: p.xs },
    input: { ...t.body, color: c.onSurface, flex: 1, minHeight: minTouchSize, paddingEnd: p.sm },
    clear: { ...center, minWidth: minTouchSize },
  };
}
