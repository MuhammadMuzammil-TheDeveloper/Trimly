import React from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

// Stale content can only be retained when the caller confirms it belongs to the current scope.
export function readState({ loading, error, empty, keepData = false }) {
  if (loading && !keepData) return 'loading';
  if (error) return keepData ? 'stale' : 'error';
  return empty ? 'empty' : 'ready';
}

// New screens use useThemedStyles(feedbackStyles). Existing screens supply their own styles.
export function feedbackStyles({ colors, typography, spacing, minTouchSize }) {
  return {
    container: { alignItems: 'center', padding: spacing.lg, gap: spacing.sm },
    title: { ...typography.subheading, color: colors.text, textAlign: 'center' },
    message: { ...typography.body, color: colors.textMuted, textAlign: 'center' },
    button: { minHeight: minTouchSize, minWidth: minTouchSize, justifyContent: 'center', paddingHorizontal: spacing.md },
    label: { ...typography.label, color: colors.text, textAlign: 'center' },
  };
}

export function Feedback({ state, title, message, icon, action, onAction, styles = {},
  color, size = 'small', disabled = false }) {
  if (state === 'ready') return null;
  const loading = state === 'loading';
  const failed = state === 'error' || state === 'stale';
  return (
    <View style={styles.container} accessibilityLiveRegion="polite" accessibilityState={{ busy: loading }}>
      {loading ? <ActivityIndicator size={size} color={color || styles.title?.color} /> : icon}
      {!!title && <Text style={styles.title}>{title}</Text>}
      {!!message && <Text style={styles.message} accessibilityRole={failed ? 'alert' : undefined}>{message}</Text>}
      {!loading && !!action && typeof onAction === 'function' && (
        <Pressable style={({ pressed }) => [styles.button, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={action}
          accessibilityState={{ disabled }} disabled={disabled} onPress={disabled ? undefined : () => onAction()}>
          <Text style={styles.label}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}
