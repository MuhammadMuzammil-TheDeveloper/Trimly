import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';

import Colors from '../../../constants/Colors';
import useAuthStore from '../../../store/useAuthStore';
import useOwnerSalonStore from '../../../store/useOwnerSalonStore';
import useSalonApplicationStore from '../../../store/useSalonApplicationStore';
import { labelOfMissing } from '../../../services/salonApplicationService';
import { STATUS, UNFINISHED_LIMIT, listChoices, nextAction, progressLine } from '../../../utils/salonApplication';

const BADGE = {
  DRAFT: ['create-outline', 'Draft', Colors.textSecondary],
  PENDING: ['time-outline', 'Awaiting verification', Colors.warning],
  REJECTED: ['close-circle-outline', 'Needs changes', Colors.error],
  APPROVED: ['checkmark-circle-outline', 'Approved', Colors.success],
  UNKNOWN: ['help-circle-outline', 'Status unavailable', Colors.textSecondary],
};
const when = value => { const date = new Date(value); return Number.isNaN(date.getTime()) ? '' : date.toDateString(); };

// One list for every location. Used as the whole owner experience before the first approval
// and from Profile > My salons afterwards.
export default function SalonApplicationsScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const logout = useAuthStore(state => state.logout);
  const { items, loaded, loading, error, recovery } = useSalonApplicationStore();
  const [recoverNote, setRecoverNote] = useState('');
  const operating = useOwnerSalonStore(state => state.salons);
  const [refreshing, setRefreshing] = useState(false);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([useSalonApplicationStore.getState().load(), useOwnerSalonStore.getState().load()]);
    if (alive.current) setRefreshing(false);
  }, []);

  // Status is read on focus and when the app returns to the foreground; never on a timer.
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));
  useEffect(() => {
    alive.current = true;
    const sub = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { alive.current = false; sub.remove(); };
  }, [refresh]);

  const hasAccess = operating.length > 0;
  const { draft, atLimit, label: addLabel } = listChoices(items, hasAccess);
  // An explicit check of an earlier new salon whose reply was lost: same request, never a guess.
  const checkEarlier = async () => {
    setRecoverNote('');
    try {
      const found = await useSalonApplicationStore.getState().recover({});
      if (found) { await refresh(); if (alive.current) setRecoverNote(`Found: ${found.name || 'your salon'} (${found.status.toLowerCase()}).`); }
    } catch (e) {
      if (alive.current && !e?.stale) setRecoverNote(e?.unconfirmed ? 'It still could not be confirmed. Try again in a moment.' : (e?.message || 'It could not be checked.'));
    }
  };
  const open = app => navigation.navigate('OwnerApplicationForm', { applicationId: app.id });

  const act = app => {
    const { kind } = nextAction(app);
    if (kind === 'continue') return open(app);
    if (kind === 'open') {
      const live = operating.find(salon => salon._id === app.branchId);
      if (live) { useOwnerSalonStore.getState().select(live._id); navigation.navigate('OwnerTabs'); }
      return undefined;
    }
    return refresh();
  };

  return (
    <SafeAreaView style={styles.fill}>
      <View style={styles.bar}>
        {hasAccess && navigation.canGoBack() ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Back" style={styles.icon} onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={24} color={Colors.primary} />
          </Pressable>
        ) : <View style={styles.icon} />}
        <Text style={styles.title} accessibilityRole="header">My salons</Text>
        <View style={styles.icon} />
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        {route.params?.submitted && (
          <View style={styles.ok} accessibilityRole="alert">
            <Ionicons name="checkmark-circle" size={20} color={Colors.success} />
            <Text style={styles.okText}>Application submitted. We will show its status here.</Text>
          </View>
        )}
        {!!route.params?.recovered && (
          <View style={styles.ok} accessibilityRole="alert">
            <Ionicons name="checkmark-circle" size={20} color={Colors.success} />
            <Text style={styles.okText}>Your earlier salon was found and is listed below{route.params.recovered === STATUS.REJECTED ? '. Open it to make the requested changes.' : '.'}</Text>
          </View>
        )}
        {!!recovery && (
          <View style={styles.warn} accessibilityRole="alert">
            <Text style={styles.text}>A new salon{recovery.name ? ` (${recovery.name})` : ''} may have been saved but we did not get the reply. Check it before starting another.</Text>
            <Pressable accessibilityRole="button" disabled={refreshing || loading} style={styles.ghost} onPress={checkEarlier}><Text style={styles.ghostText}>Check now</Text></Pressable>
          </View>
        )}
        {!!recoverNote && <Text style={styles.hint} accessibilityLiveRegion="polite">{recoverNote}</Text>}
        {atLimit && (
          <View style={styles.warn}><Text style={styles.text}>You have {UNFINISHED_LIMIT} unfinished applications, which is the most allowed. Continue a draft or correct a rejected one; a new one can be added after one is approved.</Text></View>
        )}
        {!!error && !loaded && (
          <View style={styles.warn} accessibilityRole="alert">
            <Text style={styles.text}>{error}</Text>
            <Pressable accessibilityRole="button" style={styles.ghost} onPress={refresh}><Text style={styles.ghostText}>Retry</Text></Pressable>
          </View>
        )}
        {(loading || refreshing) && !items.length && <ActivityIndicator color={Colors.secondary} style={{ marginTop: 24 }} />}

        {loaded && !items.length && !hasAccess && (
          <View style={styles.empty}>
            <Ionicons name="storefront-outline" size={44} color={Colors.secondary} />
            <Text style={styles.heading}>Register your salon</Text>
            <Text style={styles.hint}>Tell us about your salon. Once an admin verifies it, customers can find and book you.</Text>
          </View>
        )}

        {items.map(app => {
          const [icon, label, color] = BADGE[app.status];
          const action = nextAction(app);
          const live = app.status === STATUS.APPROVED && operating.some(salon => salon._id === app.branchId);
          return (
            <View key={app.id} style={styles.card}>
              <View style={styles.line}>
                <Text style={styles.name} numberOfLines={2}>{app.name || 'Untitled salon'}</Text>
                <View style={styles.badge} accessibilityLabel={`Status: ${label}`}>
                  <Ionicons name={icon} size={16} color={color} /><Text style={[styles.badgeText, { color }]}>{label}</Text>
                </View>
              </View>
              {!!app.area && <Text style={styles.hint}>{[app.area, app.city].filter(Boolean).join(', ')}</Text>}
              {app.status === STATUS.DRAFT && <Text style={styles.text}>{progressLine(app, labelOfMissing)}</Text>}
              {app.status === STATUS.PENDING && <Text style={styles.text}>
                {app.submittedAt ? `Submitted ${when(app.submittedAt)}. ` : ''}An admin is reviewing it. You cannot edit while it is in review.</Text>}
              {app.status === STATUS.REJECTED && <Text style={styles.text}>{app.rejectionReason ? `Reason: ${app.rejectionReason}` : 'The admin asked for changes.'}</Text>}
              {app.status === STATUS.APPROVED && <Text style={styles.text}>{live ? 'Customers can find this salon.' : 'Approved. Your salon is being activated — refresh in a moment.'}</Text>}
              {app.status === STATUS.UNKNOWN && <Text style={styles.text}>We could not verify this application's status, so actions are paused.</Text>}
              <Pressable accessibilityRole="button" disabled={refreshing} onPress={() => act(app)}
                style={[styles.primary, refreshing && { opacity: 0.6 }]}>
                <Text style={styles.primaryText}>{app.status === STATUS.APPROVED && !live ? 'Refresh status' : action.label}</Text>
              </Pressable>
            </View>
          );
        })}

        {loaded && (
          <Pressable accessibilityRole="button" style={styles.ghost}
            onPress={() => (draft ? open(draft) : navigation.navigate('OwnerApplicationForm'))}>
            <Ionicons name="add" size={20} color={Colors.primary} />
            <Text style={styles.ghostText}>{addLabel}</Text>
          </Pressable>
        )}
        {!hasAccess && (
          <Pressable accessibilityRole="button" style={styles.signOut} onPress={logout}>
            <Text style={styles.signOutText}>Sign out</Text>
          </Pressable>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: Colors.background },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  icon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: Colors.primary },
  body: { padding: 20, gap: 14, paddingBottom: 40 },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 24 },
  heading: { fontSize: 24, fontWeight: '800', color: Colors.primary },
  hint: { color: Colors.textSecondary, lineHeight: 20, textAlign: 'left' },
  text: { color: Colors.text, lineHeight: 21 },
  card: { backgroundColor: Colors.surface, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: Colors.border, gap: 8 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' },
  name: { flex: 1, fontSize: 17, fontWeight: '700', color: Colors.primary },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  badgeText: { fontWeight: '700', fontSize: 12, flexShrink: 1 },
  primary: { minHeight: 48, borderRadius: 12, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  primaryText: { color: Colors.textLight, fontWeight: '700' },
  ghost: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface,
    flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  ghostText: { color: Colors.primary, fontWeight: '600' },
  signOut: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  signOutText: { color: Colors.textSecondary, fontWeight: '600' },
  warn: { padding: 14, borderRadius: 12, backgroundColor: '#FBEAE8', borderWidth: 1, borderColor: Colors.error, gap: 8 },
  ok: { flexDirection: 'row', gap: 8, padding: 14, borderRadius: 12, backgroundColor: '#E8F3EC', alignItems: 'center' },
  okText: { flex: 1, color: Colors.text },
});
