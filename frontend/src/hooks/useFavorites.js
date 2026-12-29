import { useCallback, useEffect, useRef, useState } from 'react';
import favoriteService from '../services/favoriteService';
import useAuthStore from '../store/useAuthStore';
import { accountOf } from '../utils/bookingUtils';
import { messageOf } from '../utils/responseUtils';
import { friendlyMessage, toast } from '../utils/toast';

const KINDS = {
  salon: { list: 'getFavoriteSalons', add: 'addFavoriteSalon', remove: 'removeFavoriteSalon', title: 'Salon' },
  barber: { list: 'getFavoriteBarbers', add: 'addFavoriteBarber', remove: 'removeFavoriteBarber', title: 'Barber' },
};

// The saved salons or barbers of the signed-in customer, read again whenever the screen is shown.
export default function useFavorites(kind, active) {
  const { list, add, remove, title } = KINDS[kind];
  const account = useAuthStore(accountOf);
  const [state, setState] = useState({ account: '', ids: [] });
  const [busy, setBusy] = useState([]);
  const reading = useRef(0);
  const mutations = useRef(new Map());
  const sending = useRef(new Set());
  const ids = state.account === account ? state.ids : [];

  useEffect(() => {
    if (!active || !account) return undefined;
    const number = ++reading.current;
    const pendingChanges = new Map();
    mutations.current = pendingChanges;
    favoriteService[list](useAuthStore.getState().token).then(reply => {
      if (number !== reading.current || accountOf(useAuthStore.getState()) !== account) return;
      const rows = Array.isArray(reply?.favorites) ? reply.favorites : [];
      const merged = new Set(rows.map(row => row?.[kind]?._id).filter(Boolean).map(String));
      pendingChanges.forEach((added, id) => {
        if (added) merged.add(id);
        else merged.delete(id);
      });
      setState({ account, ids: [...merged] });
    }).catch(() => { /* the hearts stay as they were; saving still reports problems */ });
    return () => { reading.current++; };
  }, [active, account]);

  const toggle = useCallback(async (value) => {
    const id = String(value || '');
    const { token } = useAuthStore.getState();
    if (!id || !token || !account || sending.current.has(id) ||
        accountOf(useAuthStore.getState()) !== account) return;
    const saved = ids.includes(id);
    sending.current.add(id);
    setBusy([...sending.current]);
    try {
      await favoriteService[saved ? remove : add](id, token);
      if (accountOf(useAuthStore.getState()) !== account) return;
      // A list that was still loading was read before this change.
      mutations.current.set(id, !saved);
      setState(previous => {
        const rest = previous.account === account ? previous.ids.filter(row => row !== id) : [];
        return { account, ids: saved ? rest : [...rest, id] };
      });
    } catch (error) {
      if (accountOf(useAuthStore.getState()) === account) {
        toast.error(friendlyMessage(error, `Couldn't ${saved ? 'remove' : 'save'} ${title}. Please try again.`));
      }
    } finally {
      sending.current.delete(id);
      setBusy([...sending.current]);
    }
  }, [account, ids]);

  return { has: id => ids.includes(String(id)), isBusy: id => busy.includes(String(id)), toggle };
}
