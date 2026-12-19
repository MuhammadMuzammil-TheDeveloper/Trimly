import { useCallback, useEffect, useRef, useState } from 'react';
import salonService from '../services/salonService';
import useAuthStore from '../store/useAuthStore';
import { accountOf } from '../utils/bookingUtils';
import { recommendationView } from '../utils/recommendations';

// P4-36: personalised rows belong to one account and are never shown to another.
export default function useRecommendations(active) {
  const account = useAuthStore(accountOf);
  const token = useAuthStore(state => state.token);
  const [state, setState] = useState({ account: '', view: null, loading: false, error: '' });
  const read = useRef(0);

  const load = useCallback(async () => {
    const number = ++read.current;
    if (!token || !account) { setState({ account: '', view: null, loading: false, error: '' }); return; }
    setState(previous => ({ account, view: previous.account === account ? previous.view : null, loading: true, error: '' }));
    const current = () => number === read.current && accountOf(useAuthStore.getState()) === account;
    try {
      const data = await salonService.getRecommendations(token);
      if (current()) setState({ account, view: recommendationView(data), loading: false, error: '' });
    } catch (error) {
      if (current()) setState({ account, view: null, loading: false, error: 'Recommendations could not be loaded.' });
    }
  }, [token, account]);

  useEffect(() => {
    if (active) load();
    return () => { read.current++; };
  }, [active, load]);

  return { ...(state.account === account ? state : { view: null, loading: !!active, error: '' }), reload: load };
}
