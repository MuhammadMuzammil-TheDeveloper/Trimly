import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';

import useAuthStore from '../store/useAuthStore';
import useOwnerSalonStore from '../store/useOwnerSalonStore';
import useSalonApplicationStore from '../store/useSalonApplicationStore';
import { listChoices, nextAction } from '../utils/salonApplication';

export default function useSalonApplications() {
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

  return {
    navigation, route, logout, items, loaded, loading, error, recovery, recoverNote, operating,
    refreshing, refresh, hasAccess, draft, atLimit, addLabel, checkEarlier, open, act,
  };
}
