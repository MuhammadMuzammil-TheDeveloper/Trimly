import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import useAuthStore from '../store/useAuthStore';
import { accountOf } from '../utils/bookingUtils';
import { messageOf } from '../utils/responseUtils';
import { getLoyaltySummary, getLoyaltyHistory } from '../services/loyaltyService';

// Keep summary and history independent. An error on one must not erase the other.
export default function useLoyalty(account, page = null) {
  const [result, setResult] = useState(null);
  const [version, update] = useState(0);
  const reload = useCallback(() => update(n => n + 1), []);
  const signedIn = useAuthStore(state => !!state.token && !!account && accountOf(state) === account);
  const sequence = useRef(0);

  useFocusEffect(useCallback(() => {
    const request = ++sequence.current;
    const current = () => request === sequence.current &&
      !!useAuthStore.getState().token && accountOf(useAuthStore.getState()) === account;
    if (!signedIn || !current()) return;
    const scope = { account, page, version };
    setResult({ ...scope, loading: true });
    const token = useAuthStore.getState().token;
    const pending = page === null ? getLoyaltySummary(token) : getLoyaltyHistory(token, page);
    pending.then(data => {
      if (current()) setResult({ ...scope, data });
    }).catch(error => {
      if (current()) setResult({ ...scope, error: messageOf(error, 'Rewards are currently unavailable.') });
    });
    return () => { sequence.current++; };
  }, [account, signedIn, page, version]));

  if (!signedIn) return { error: 'Sign in to see your points.', reload };
  const visible = result?.account === account && result.page === page && result.version === version;
  return { ...(visible ? result : { loading: true }), reload };
}
