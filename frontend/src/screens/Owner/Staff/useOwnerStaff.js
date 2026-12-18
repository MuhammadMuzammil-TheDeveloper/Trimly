import { useCallback, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import useAuthStore from '../../../store/useAuthStore';
import useOwnerSalonStore, { activeSalonId } from '../../../store/useOwnerSalonStore';
import { accountOf } from '../../../utils/bookingUtils';
import { messageOf } from '../../../utils/responseUtils';
import staff, { currentStaffScope } from '../../../services/ownerStaffService';

export function useStaffScope(expected) {
  const ownerId = useAuthStore(accountOf);
  const signedIn = useAuthStore(state => !!state.token);
  const branchId = useOwnerSalonStore(activeSalonId);
  return useMemo(() => {
    if (!signedIn || !ownerId || !branchId) return null;
    if (expected && (expected.ownerId !== ownerId || expected.branchId !== branchId)) return null;
    return { ownerId, branchId };
  }, [ownerId, signedIn, branchId, expected?.ownerId, expected?.branchId]);
}

// Results are only rendered for their own query, even during a search delay.
export function useStaffRead(scope, load, delay = 0) {
  const [answer, setAnswer] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const reload = useCallback(() => setRefresh(n => n + 1), []);
  useFocusEffect(useCallback(() => {
    if (!scope) return;
    let live = true;
    const publish = result => {
      if (live && currentStaffScope(scope)) setAnswer({ scope, load, refresh, ...result });
    };
    const run = async () => {
      if (!live || !currentStaffScope(scope)) return;
      try {
        publish({ loading: true });
        const data = await load();
        publish({ data });
      } catch (error) {
        publish({ error: messageOf(error) });
      }
    };
    const timer = setTimeout(run, delay);
    return () => { live = false; clearTimeout(timer); };
  }, [scope, load, delay, refresh]));
  if (!scope) return { error: 'Return to Staff and choose your salon again.', reload };
  const same = answer?.scope === scope && answer.load === load && answer.refresh === refresh;
  return { ...(same ? answer : { loading: true }), reload };
}

// A confirmation dialog can outlive the screen that opened it.
export function useStaffWrite(scope) {
  const focus = useRef(null);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  useFocusEffect(useCallback(() => {
    focus.current = {};
    return () => { focus.current = null; };
  }, [scope]));
  const prepare = (send, done, onBlocked) => {
    const opened = focus.current;
    const current = () => opened && opened === focus.current && currentStaffScope(scope);
    let spent = false;
    return async () => {
      if (!current() || lock.current || uncertain || spent) return;
      spent = true;
      lock.current = true;
      setBusy(true);
      setError('');
      let result;
      try {
        result = await send(current);
      } catch (failure) {
        if (current()) {
          const info = failure?.response?.data?.error;
          if (onBlocked && info?.code === 'BARBER_HAS_UPCOMING_BOOKINGS') onBlocked(info.details?.count);
          else {
            setError(messageOf(failure));
            if (failure.uncertain) setUncertain(true);
          }
        }
        return;
      } finally {
        lock.current = false;
        setBusy(false);
      }
      if (current()) done(result);
    };
  };
  return { busy, error, uncertain, prepare, clearError: () => setError('') };
}

export default function useOwnerStaff(scope) {
  const [search, setSearch] = useState('');
  const [page, goToPage] = useState(1);
  const load = useCallback(async () => {
    const result = await staff.getBarbers(scope, page, search);
    if (page > result.totalPages) {
      return staff.getBarbers(scope, result.totalPages, search);
    }
    return result;
  }, [scope, page, search]);
  const { data, error, loading, reload } = useStaffRead(scope, load, search ? 300 : 0);
  return {
    barbers: data?.barbers || [], total: data?.total, page: data?.page || page,
    totalPages: data?.totalPages || 1, error, loading, refreshBarbers: reload,
    search, setSearch: value => { goToPage(1); setSearch(value); },
    goToPage: value => { if (value === page) reload(); else goToPage(value); },
  };
}
