import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Modal, View, Text, Pressable, ScrollView, StyleSheet, ActivityIndicator,
  KeyboardAvoidingView, Platform, TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ui as theme, touch } from '../../theme/luxury';
import { messageOf } from '../../utils/responseUtils';
import ToastHost from '../../components/shared/ToastHost';

export const ui = StyleSheet.create({
  fill: { flex: 1, ...theme.canvas },
  bar: { ...theme.hero, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 16 },
  body: { padding: 20, paddingBottom: 44, gap: 12 },
  card: { ...theme.card, padding: 16, gap: 7 },
  heading: { ...theme.type.subheading, color: theme.c.onCard, flexShrink: 1 },
  barTitle: { ...theme.type.subheading, color: theme.c.onChrome, flexShrink: 1 },
  label: theme.label,
  text: { ...theme.type.body, color: theme.c.onCard },
  muted: theme.muted,
  error: { color: theme.c.onError, lineHeight: 21 },
  gold: { color: theme.c.goldOnCard, fontWeight: '700' },
  button: { ...theme.action, paddingHorizontal: 14, paddingVertical: 12 },
  danger: { backgroundColor: theme.c.onError },
  input: { ...theme.field, color: theme.c.onCard, padding: 14 },
  line: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
});

export function Panel({ title, onClose, children, busy = false }) {
  return (
    <Modal visible animationType="slide" onRequestClose={() => { if (!busy) onClose(); }}>
      <SafeAreaView style={ui.fill}>
        <View style={ui.bar}>
          <Text style={ui.barTitle}>{title}</Text>
          <Pressable style={touch(theme.iconButton)} disabled={busy} accessibilityRole="button" hitSlop={10} onPress={onClose}>
            <Text style={theme.actionText}>Close</Text>
          </Pressable>
        </View>
        <KeyboardAvoidingView style={ui.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={ui.body}>
            {children}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
      <ToastHost />
    </Modal>
  );
}

export function Button({ title, onPress, disabled = false, danger = false }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed }) => [ui.button, danger && ui.danger, (disabled || pressed) && { opacity: 0.5 }]}>
    <Text style={theme.actionText}>{title}</Text>
  </Pressable>;
}

export const Field = props => (
  <TextInput style={ui.input} placeholderTextColor={theme.c.onCardMuted}
    accessibilityLabel={props.placeholder} {...props} />
);

// A changed resource or unmounted panel invalidates late results, including errors.
export function useResource(load) {
  const [state, set] = useState({ loading: true });
  const version = useRef(0);
  const reload = useCallback(async () => {
    const current = ++version.current;
    set({ loading: true, source: load });
    try {
      const data = await load();
      if (current === version.current) set({ data, source: load });
    } catch (error) {
      if (current === version.current) set({ error: messageOf(error), source: load });
    }
  }, [load]);
  useEffect(() => {
    reload();
    return () => { version.current++; };
  }, [reload]);
  // Reads again behind what is shown; a failed background read keeps the last answer.
  const refresh = useCallback(async () => {
    const current = ++version.current;
    try {
      const data = await load();
      if (current === version.current) set({ data, source: load });
    } catch { /* the Retry and Refresh buttons still report problems */ }
  }, [load]);
  return { ...(state.source === load ? state : { loading: true }), reload, refresh };
}

export function State({ result, children }) {
  if (result.loading) return <ActivityIndicator color={theme.c.goldOnCard} />;
  if (result.error) return <><Text style={ui.error}>{result.error}</Text>
    <Button title="Retry" onPress={result.reload} /></>;
  return children;
}

export function useAction() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async work => {
    if (lock.current) return;
    lock.current = true;
    setError('');
    setBusy(true);
    try { await work(); }
    catch (failure) { setError(messageOf(failure, 'Unable to save. Please retry.')); }
    finally { lock.current = false; setBusy(false); }
  };
  return { run, busy, error, setError };
}
