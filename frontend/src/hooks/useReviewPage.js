import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import useAuthStore from '../store/useAuthStore';
import useOwnerSalonStore, { activeSalonId } from '../store/useOwnerSalonStore';
import reviewService from '../services/reviewService';
import { accountOf } from '../utils/bookingUtils';
import { messageOf } from '../utils/responseUtils';

// An owner's reviews need the role as it is now, not only the salon that was selected with it.
export const isOwner = state => !!state.token && !!state.user?.roles?.includes('SALON_OWNER');

export function useReviewSalon(allowed = true) {
  const account = useAuthStore(accountOf);
  const signedIn = useAuthStore(state => !!state.token);
  const state = useOwnerSalonStore();
  useEffect(() => {
    if (allowed && account && signedIn && !useOwnerSalonStore.getState().loaded) {
      useOwnerSalonStore.getState().load();
    }
  }, [account, allowed, signedIn]);
  return { ...state, branchId: activeSalonId(state) };
}

// A new `visit` starts again from page one, as a feedback alert does.
export default function useReviewPage(kind, id, limit = 10, visit = 0) {
  const account = useAuthStore(accountOf);
  const token = useAuthStore(state => state.token);
  const scope = [account, kind, id, limit, visit].join('/');
  const [cursor, setCursor] = useState(null);
  const page = cursor?.scope === scope ? cursor.page : 1;
  const change = useCallback(next => setCursor({ scope, page: next }), [scope]);
  const [result, setResult] = useState(null);
  const sequence = useRef(0);
  const latest = useRef();
  latest.current = { scope, paged: cursor?.scope === scope };
  const given = useRef(null);
  const permitted = useAuthStore(state => kind !== 'owner' || isOwner(state));
  const enabled = !!account && !!token && permitted && (kind === 'mine' || !!id);

  const reload = useCallback(async () => {
    const version = ++sequence.current;
    if (!enabled) {
      setResult(null);
      return;
    }
    const current = () => version === sequence.current && accountOf(useAuthStore.getState()) === account &&
      !!useAuthStore.getState().token &&
      (kind !== 'owner' || (isOwner(useAuthStore.getState()) && activeSalonId(useOwnerSalonStore.getState()) === id));
    if (!current()) return;
    setResult({ scope, page, loading: true });
    try {
      const data = await reviewService.list(kind, id, token, page, limit);
      if (!current()) return;
      if (page > Math.max(1, data.totalPages)) {
        change(Math.max(1, data.totalPages));
        return;
      }
      setResult({ scope, page, data });
    } catch (error) {
      if (current()) setResult({ scope, page, error: messageOf(error, 'Unable to load reviews.'), status: error?.response?.status });
    }
  }, [account, change, enabled, id, kind, limit, page, scope, token]);

  // Shows a page that was already read, unless the reader has chosen a page meanwhile.
  const show = useCallback((next, data) => {
    if (latest.current.scope !== scope || latest.current.paged) return;
    sequence.current++;
    given.current = scope + '/' + next;
    setResult({ scope, page: next, data });
    change(next);
  }, [change, scope]);

  useFocusEffect(useCallback(() => {
    const ready = given.current === scope + '/' + page;
    given.current = null;
    if (!ready) reload();
    return () => { sequence.current++; };
  }, [page, reload, scope]));

  const visible = enabled && result?.scope === scope && result.page === page ? result : null;
  return {
    page, change, reload, show, data: visible?.data, status: visible?.status, loading: enabled && (!visible || !!visible.loading),
    error: visible?.error, reviews: visible?.data?.reviews ?? [],
    pages: visible?.data?.totalPages ?? 0, stats: visible?.data?.stats,
  };
}
