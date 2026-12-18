import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Modal, View, Text, Pressable, ScrollView, StyleSheet, ActivityIndicator,
  KeyboardAvoidingView, Platform, TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Colors from '../../constants/Colors';
import { messageOf } from '../../utils/responseUtils';

export const ui = StyleSheet.create({
  fill: { flex: 1, backgroundColor: Colors.backgroundDark },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderColor: Colors.borderDark },
  body: { padding: 20, paddingBottom: 44, gap: 12 },
  card: { padding: 16, borderRadius: 16, backgroundColor: Colors.surfaceDark, gap: 7 },
  heading: { fontSize: 20, fontWeight: '700', color: Colors.textLight, flexShrink: 1 },
  label: { fontSize: 16, fontWeight: '600', color: Colors.textLight },
  text: { color: Colors.textLight, lineHeight: 21 },
  muted: { color: '#C3B8AB', lineHeight: 20 },
  error: { color: '#FFA593', lineHeight: 21 },
  gold: { color: Colors.accent, fontWeight: '700' },
  button: { minHeight: 44, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12,
    justifyContent: 'center', alignItems: 'center', backgroundColor: Colors.surfaceDarkSecondary },
  input: { color: Colors.textLight, borderWidth: 1, borderColor: Colors.borderDark,
    borderRadius: 12, padding: 14, minHeight: 48, backgroundColor: Colors.backgroundDark },
  line: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
});

export function Panel({ title, onClose, children, busy = false }) {
  return (
    <Modal visible animationType="slide" onRequestClose={() => { if (!busy) onClose(); }}>
      <SafeAreaView style={ui.fill}>
        <View style={ui.bar}>
          <Text style={ui.heading}>{title}</Text>
          <Pressable disabled={busy} accessibilityRole="button" hitSlop={10} onPress={onClose}>
            <Text style={ui.gold}>Close</Text>
          </Pressable>
        </View>
        <KeyboardAvoidingView style={ui.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={ui.body}>
            {children}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

export function Button({ title, onPress, disabled = false, danger = false }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed }) => [ui.button, (disabled || pressed) && { opacity: 0.5 }]}>
    <Text style={danger ? ui.error : ui.gold}>{title}</Text>
  </Pressable>;
}

export const Field = props => (
  <TextInput style={ui.input} placeholderTextColor={Colors.textMuted}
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
  if (result.loading) return <ActivityIndicator color={Colors.accent} />;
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
