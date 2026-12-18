import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import useAuthStore from '../store/useAuthStore';
import useOwnerSalonStore, { activeSalonId } from '../store/useOwnerSalonStore';
import reviewService from '../services/reviewService';
import { accountOf } from '../utils/bookingUtils';
import { messageOf } from '../utils/responseUtils';

export function useReviewSalon() {
  const account = useAuthStore(accountOf);
  const signedIn = useAuthStore(state => !!state.token);
  const state = useOwnerSalonStore();
  useEffect(() => {
    if (account && signedIn && !useOwnerSalonStore.getState().loaded) {
      useOwnerSalonStore.getState().load();
    }
  }, [account, signedIn]);
  return { ...state, branchId: activeSalonId(state) };
}

export default function useReviewPage(kind, id, limit = 10) {
  const account = useAuthStore(accountOf);
  const token = useAuthStore(state => state.token);
  const scope = [account, kind, id, limit].join('/');
  const [cursor, setCursor] = useState(null);
  const page = cursor?.scope === scope ? cursor.page : 1;
  const change = useCallback(next => setCursor({ scope, page: next }), [scope]);
  const [result, setResult] = useState(null);
  const sequence = useRef(0);
  const enabled = !!account && !!token && (kind === 'mine' || !!id);

  const reload = useCallback(async () => {
    const version = ++sequence.current;
    if (!enabled) return;
    const current = () => version === sequence.current && accountOf(useAuthStore.getState()) === account &&
      !!useAuthStore.getState().token &&
      (kind !== 'owner' || activeSalonId(useOwnerSalonStore.getState()) === id);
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
      if (current()) setResult({ scope, page, error: messageOf(error, 'Unable to load reviews.') });
    }
  }, [account, change, enabled, id, kind, limit, page, scope, token]);

  useFocusEffect(useCallback(() => {
    reload();
    return () => { sequence.current++; };
  }, [reload]));

  const visible = enabled && result?.scope === scope && result.page === page ? result : null;
  return {
    page, change, reload, loading: enabled && (!visible || !!visible.loading),
    error: visible?.error, reviews: visible?.data?.reviews ?? [],
    pages: visible?.data?.totalPages ?? 0, stats: visible?.data?.stats,
  };
}
