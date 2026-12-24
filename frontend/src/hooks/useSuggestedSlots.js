import { useEffect, useRef, useState } from 'react';
import bookingService from '../services/bookingService';
import useAuthStore from '../store/useAuthStore';
import { suggestionKey, suggestionView } from '../utils/slotSuggestions';

// P4-37: loads suggested times after the real slots for the same selection have
// loaded, and drops any reply that arrives after the selection or account changed.
export default function useSuggestedSlots({ barberId, date, serviceIds, slots, ready, token }) {
  const [state, setState] = useState({ key: '', view: null, error: false, loading: false });
  const [attempt, setAttempt] = useState(0);
  const latest = useRef('');
  const key = suggestionKey(barberId, date, serviceIds);
  const account = useAuthStore(s => s.user?._id || s.user?.id || '');

  useEffect(() => {
    const request = `${key}|${account}|${attempt}|${Date.now()}`;
    latest.current = request;
    if (!ready || !token || !barberId || !date || !serviceIds?.length || !slots?.some(slot => slot?.isAvailable === true)) {
      setState({ key, view: null, error: false, loading: false });
      return undefined;
    }
    setState({ key, view: null, error: false, loading: true });
    const same = () => latest.current === request &&
      (useAuthStore.getState().user?._id || useAuthStore.getState().user?.id || '') === account;
    Promise.resolve().then(() => bookingService.getSuggestedSlots(barberId, date, serviceIds, token))
      .then(data => {
        if (same()) setState({ key, view: suggestionView(data, slots, { barberId, date, serviceIds }), error: false, loading: false });
      })
      .catch(() => {
        if (same()) setState({ key, view: null, error: true, loading: false });
      });
    return () => { if (latest.current === request) latest.current = ''; };
  }, [key, ready, token, slots, account, attempt]);

  // Never show a result from an earlier selection.
  const current = state.key === key ? state : { view: null, error: false, loading: false };
  return { ...current, retry: () => setAttempt(value => value + 1) };
}
