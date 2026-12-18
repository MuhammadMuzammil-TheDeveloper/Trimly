import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

// Reads fresh data while a screen is in front: on focus, when the app returns,
// and on a bounded interval. Reads never overlap and stop on blur or background.
export default function useLiveRefresh(load, interval = 0, key = '') {
  const latest = useRef(load);
  useEffect(() => { latest.current = load; });

  useFocusEffect(useCallback(() => {
    let active = true;
    let running = false;
    let timer = null;
    const run = async () => {
      if (!active || running || AppState.currentState === 'background') return;
      running = true;
      try { await latest.current?.(); }
      catch { /* The screen keeps its last data and its own error state. */ }
      finally { running = false; }
    };
    run();
    if (interval > 0) timer = setInterval(run, interval);
    const sub = AppState.addEventListener('change', state => { if (state === 'active') run(); });
    return () => {
      active = false;
      if (timer) clearInterval(timer);
      sub?.remove?.();
    };
  }, [interval, key]));
}
