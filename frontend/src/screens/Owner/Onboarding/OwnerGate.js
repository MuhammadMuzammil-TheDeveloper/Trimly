import React, { useCallback, useEffect, useRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Colors from '../../../constants/Colors';
import useAuthStore from '../../../store/useAuthStore';
import useOwnerSalonStore from '../../../store/useOwnerSalonStore';
import useSalonApplicationStore from '../../../store/useSalonApplicationStore';
import { accountOf } from '../../../utils/bookingUtils';
import { ownerAccess } from '../../../utils/salonApplication';

// Decides, once the session is ready, between the dashboard and salon registration.
// A failed or unfinished answer is never treated as "no salons".
export default function OwnerGate({ operating, onboarding }) {
  const salons = useOwnerSalonStore();
  const applications = useSalonApplicationStore();
  const account = useAuthStore(state => accountOf(state));
  const logout = useAuthStore(state => state.logout);
  const last = useRef({ account: '', mode: '' });

  const load = useCallback(() => {
    useOwnerSalonStore.getState().load();
    useSalonApplicationStore.getState().load();
  }, []);
  useEffect(() => { load(); }, [account, load]);   // once per account; retry is a tap

  // The last confirmed mode is kept across a transient failure (so a dirty draft is never
  // unmounted by a failed refresh), but a successful answer or an explicit denial replaces it.
  if (last.current.account !== account) last.current = { account, mode: '' };
  const access = ownerAccess(salons, applications, last.current.mode);
  if (access === 'operating' || access === 'onboarding') last.current.mode = access;
  else if (access === 'error') last.current.mode = '';

  if (access === 'operating') return operating;
  if (access === 'onboarding') return onboarding;
  if (access === 'loading') {
    return <SafeAreaView style={styles.center}><ActivityIndicator size="large" color={Colors.secondary} /></SafeAreaView>;
  }
  return (
    <SafeAreaView style={styles.center}>
      <View style={styles.box} accessibilityRole="alert">
        <Text style={styles.title}>We could not load your salons</Text>
        <Text style={styles.text}>{salons.error || applications.error || 'Check your connection and try again.'}</Text>
        <Pressable accessibilityRole="button" style={styles.primary} onPress={load}><Text style={styles.primaryText}>Retry</Text></Pressable>
        <Pressable accessibilityRole="button" style={styles.ghost} onPress={logout}><Text style={styles.ghostText}>Sign out</Text></Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, backgroundColor: Colors.background, justifyContent: 'center', padding: 24 },
  box: { gap: 12 },
  title: { fontSize: 22, fontWeight: '800', color: Colors.primary },
  text: { color: Colors.textSecondary, lineHeight: 21 },
  primary: { minHeight: 52, borderRadius: 14, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: Colors.textLight, fontWeight: '700' },
  ghost: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  ghostText: { color: Colors.textSecondary, fontWeight: '600' },
});
