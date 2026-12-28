import { useEffect, useState } from 'react';
import useAuthStore from '../store/useAuthStore';
import salonService from '../services/salonApplicationService';

// Authenticated photos stay in component memory and never enter the public image cache.
export default function useStorefrontPreview({ applicationId, assetId, account, stillHere }) {
  const [state, setState] = useState({ uri: '', failed: false, loading: true });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ uri: '', failed: false, loading: true });
    salonService.photoContent(useAuthStore.getState().token, applicationId, assetId)
      .then(uri => { if (live && stillHere(account)) setState({ uri, failed: false, loading: false }); })
      .catch(() => { if (live && stillHere(account)) setState({ uri: '', failed: true, loading: false }); });
    return () => { live = false; };   // the bytes are dropped with the component
  }, [applicationId, assetId, attempt, account]);
  return { ...state, retry: () => setAttempt(n => n + 1) };
}
