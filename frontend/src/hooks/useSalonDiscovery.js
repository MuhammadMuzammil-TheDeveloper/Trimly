import { useCallback, useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import salonService from '../services/salonService';
import useAuthStore from '../store/useAuthStore';
import { accountOf } from '../utils/bookingUtils';
import { messageOf } from '../utils/responseUtils';

export const NEARBY_KM = 5;
const GPS_WAIT = 12000;

// The customer's position, or the reason there is none: 'denied' or 'unavailable'.
export async function readPosition() {
  let timer;
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return { reason: 'denied' };
    const found = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('No position')), GPS_WAIT); }),
    ]);
    return { position: [found.coords.longitude, found.coords.latitude] };
  } catch {
    return { reason: 'unavailable' };
  } finally {
    clearTimeout(timer);
  }
}

const NOTICES = {
  denied: 'Location is off, so all salons are shown.',
};

const EMPTY = { account: '', mode: 'nearby', query: '', salons: [], loading: true, error: '', notice: '', results: 0 };

// The salons on the map and in the list. One request counts at a time: the latest one,
// for the account that asked. A refreshed token changes nothing on screen.
export default function useSalonDiscovery() {
  const account = useAuthStore(accountOf);
  const [state, setState] = useState(EMPTY);
  const [userLocation, setUserLocation] = useState(null);
  const reading = useRef(0);
  const last = useRef({ mode: 'nearby', query: '' });
  // Where clearing a search returns to.
  const base = useRef('nearby');

  const load = useCallback(async (mode, query = '') => {
    const number = ++reading.current;
    last.current = { mode, query };
    if (mode === 'nearby' || mode === 'all') base.current = mode;
    const { token } = useAuthStore.getState();
    if (!account || !token) {
      setState({ ...EMPTY, loading: false, error: 'Please sign in again to find salons.' });
      return;
    }
    const current = () => number === reading.current && accountOf(useAuthStore.getState()) === account;
    setState(previous => ({ ...(previous.account === account ? previous : EMPTY),
      account, mode, query, loading: true, error: '', notice: '' }));
    try {
      let shown = mode;
      let notice = '';
      let rows;
      if (mode === 'nearby') {
        const { position, reason } = await readPosition();
        if (!current()) return;
        setUserLocation(position || null);
        if (position) {
          rows = await salonService.getNearbySalons(
            { longitude: position[0], latitude: position[1], radius: NEARBY_KM }, useAuthStore.getState().token);
        } else {
          shown = 'all';
          // Only a refused permission is explained; a position that was not found just lists every salon.
          notice = NOTICES[reason] || '';
          rows = await salonService.getSalons(useAuthStore.getState().token);
        }
      } else if (mode === 'all') rows = await salonService.getSalons(token);
      else if (mode === 'area') rows = await salonService.getSalonsByArea(query, token);
      else rows = await salonService.searchSalons(query, token);
      if (!current()) return;
      const salons = (Array.isArray(rows) ? rows : []).filter(row => row?._id);
      setState({ account, mode: shown, query, salons, loading: false, error: '', notice, results: number });
    } catch (error) {
      if (current()) {
        setState({ account, mode, query, salons: [], loading: false, notice: '', results: number,
          error: messageOf(error, 'Salons could not be loaded. Check your connection.') });
      }
    }
  }, [account]);

  useEffect(() => {
    setUserLocation(null);
    load('nearby');
    return () => { reading.current++; };
  }, [load]);

  const mine = state.account === account ? state : EMPTY;
  return {
    ...mine,
    userLocation,
    setUserLocation,
    load,
    retry: () => load(last.current.mode, last.current.query),
    // Only a filtered list has something to restore.
    clear: () => { if (['search', 'area'].includes(last.current.mode)) load(base.current); },
  };
}
