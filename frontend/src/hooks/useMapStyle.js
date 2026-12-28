import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchMapStyle } from '../services/mapStyleService';
import exploreMapStyle from '../utils/exploreMapStyle';

const MAP_WAIT = 15000;

// A modal keeps its loaded style across closes. Each map owns its own request,
// retry counter and native loading state. Theme switches reuse the source.
export default function useMapStyle(enabled, palette = null) {
  const [source, setSource] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);
  const [status, setStatus] = useState('loading');
  const tiles = useMemo(() => exploreMapStyle(source, palette), [source, palette]);

  useEffect(() => {
    if (!enabled || source) return;
    let active = true;
    const request = new AbortController();
    const timer = setTimeout(() => {
      active = false;
      request.abort();
      setStatus('failed');
    }, MAP_WAIT);
    setStatus('loading');
    fetchMapStyle(request.signal)
      .then(style => { if (active) setSource(style); })
      .catch(() => { if (active) setStatus('failed'); })
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
      request.abort();
    };
  }, [enabled, source, attempt]);

  const retry = () => {
    generation.current++;
    setSource(null);
    setStatus('loading');
    setAttempt(value => value + 1);
  };

  return {
    tiles, retry, attempt,
    ready: status === 'ready',
    failed: status === 'failed',
    onReady: () => { if (attempt === generation.current) setStatus('ready'); },
    onFailure: () => {
      if (attempt === generation.current) setStatus(previous => previous === 'ready' ? previous : 'failed');
    },
  };
}
