import { useCallback, useEffect, useRef, useState } from 'react';
import bookingService from '../services/bookingService';
import useAuthStore from '../store/useAuthStore';
import { accountOf } from '../utils/bookingUtils';
import { readPrice } from '../utils/pricing';
import { selectionKey } from '../utils/redemption';

const IDLE = { key: '', price: null, loading: false, error: '' };

// P4-39: the server's price for this exact selection, with no points. It is asked for even when loyalty
// is off. A reply is used only for the selection and account it was asked for; anything older, or a
// reply whose amounts do not add up, is dropped. A queue request has no fixed price and is never asked.
export default function usePriceQuote({ enabled, barberProfileId, serviceIds, date, startTime }) {
  const account = useAuthStore(accountOf);
  const [state, setState] = useState(IDLE);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(0);
  const ready = !!(enabled && account && barberProfileId && date && startTime && serviceIds?.length);
  const key = selectionKey({ account, barberProfileId, serviceIds, date, startTime, points: 0, enabled: ready });

  // Returns the reply so a caller that asked again (after PRICE_CHANGED) can read the new price at once.
  const load = useCallback(async () => {
    const request = ++latest.current;
    const current = () => request === latest.current && accountOf(useAuthStore.getState()) === account;
    setState({ ...IDLE, key, loading: true });
    try {
      const data = await bookingService.getBookingQuote({ barberProfileId, serviceIds, date, startTime },
        useAuthStore.getState().token);
      if (!current()) return null;
      const price = readPrice(data);
      setState({ key, price, loading: false, error: price ? '' : 'The price could not be confirmed. Try again.' });
      return price;
    } catch (failure) {
      if (!current()) return null;
      const offline = failure?.isAxiosError && !failure.response;
      setState({ key, price: null, loading: false,
        error: failure?.response?.data?.error?.message || (offline ? 'No connection. The price was not checked.' : 'The price could not be checked. Try again.') });
      return null;
    }
  }, [key, account, attempt]);

  useEffect(() => {
    if (!ready) {
      latest.current++;
      setState(IDLE);
      return undefined;
    }
    load();
    return () => { latest.current++; };
  }, [key, attempt, ready]);

  // Never show a price for an earlier selection or another account.
  const mine = ready && state.key === key ? state : { ...IDLE, loading: ready };
  return { ...mine, retry: () => setAttempt(n => n + 1), refresh: load };
}
