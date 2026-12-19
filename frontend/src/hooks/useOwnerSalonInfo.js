import { useCallback, useEffect, useRef, useState } from 'react';
import salonService from '../services/salonService';
import useAuthStore from '../store/useAuthStore';
import { accountOf } from '../utils/bookingUtils';
import { messageOf } from '../utils/responseUtils';

const EMPTY = { scope: '', detail: null, hours: null, notSet: false, loading: true, error: '' };

// What customers see of the owner's selected salon: its public details and opening hours.
// There is no owner endpoint for either, so this is read-only. Answers for another salon or
// another account are dropped, and a refreshed token changes nothing.
export default function useOwnerSalonInfo(branchId) {
  const account = useAuthStore(accountOf);
  const scope = `${account}/${branchId || ''}`;
  const [state, setState] = useState(EMPTY);
  const reading = useRef(0);

  const reload = useCallback(async () => {
    const number = ++reading.current;
    const { token } = useAuthStore.getState();
    if (!account || !token || !branchId) {
      setState({ ...EMPTY, scope, loading: false });
      return;
    }
    const current = () => number === reading.current && accountOf(useAuthStore.getState()) === account;
    setState({ ...EMPTY, scope });
    const [detail, hours] = await Promise.allSettled([
      salonService.getSalonDetails(branchId, token),
      salonService.getSalonOpeningHours(branchId, token),
    ]);
    if (!current()) return;
    // A salon whose hours were never entered answers 404; that is not a failure.
    const notSet = hours.status === 'rejected' && hours.reason?.response?.status === 404;
    const failure = [detail, hours].find(part => part.status === 'rejected' && !(part === hours && notSet));
    setState({
      scope,
      detail: detail.status === 'fulfilled' ? detail.value || null : null,
      hours: hours.status === 'fulfilled' && Array.isArray(hours.value?.openingHours) ? hours.value.openingHours : null,
      notSet,
      loading: false,
      error: failure ? messageOf(failure.reason, 'The salon could not be loaded. Check your connection.') : '',
    });
  }, [account, branchId, scope]);

  useEffect(() => {
    reload();
    return () => { reading.current++; };
  }, [reload]);

  // Nothing from a previous salon or account is shown while the next one loads.
  return state.scope === scope ? { ...state, reload } : { ...EMPTY, reload };
}
