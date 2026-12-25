import { useEffect, useRef } from 'react';
import * as Notifications from 'expo-notifications';

import { accountId, closesForms, roleRoots, routeOrInbox } from '../utils/noticeRoute';
import { askToLeave } from '../utils/unsavedEdits';
import navigationRef from '../navigation/navigationRef';
import pushNotificationService from '../services/pushNotificationService';
import useAuthStore from '../store/useAuthStore';
import useNotificationStore from '../store/useNotificationStore';

const signedAccount = state => state.isAuthenticated && state.token && accountId(state.user);
const refreshBadge = () => {
  const state = useAuthStore.getState();
  if (!state.isInitializing && signedAccount(state)) {
    useNotificationStore.getState().fetchUnreadCount();
  }
};

function responseKey(response) {
  const request = response?.notification?.request;
  const data = request?.content?.data;
  // A later proposal can reuse the database id. Deduplicate a delivery only.
  if (data?.notificationId && data?.sentAt) {
    return JSON.stringify([data.recipientId, data.notificationId, data.sentAt]);
  }
  return request?.identifier || data?.notificationId;
}

// The role area the user is in now, looking below screens such as Payment.
function activeRole() {
  if (!navigationRef.isReady()) return undefined;
  const state = navigationRef.getRootState();
  const routes = state?.routes || [];
  for (let i = state?.index ?? routes.length - 1; i >= 0; i--) {
    const role = roleRoots[routes[i]?.name];
    if (role) return role;
  }
}

// RootNavigator stays mounted across session restoration, login and logout.
// ownerDenied: the server refused this account's salon list.
const usePushNotificationHandler = (ownerDenied = false) => {
  const handled = useRef(new Set());
  const pending = useRef(null);
  const denied = useRef(false);

  // Once ready, only an owner tap can still be waiting. A refused owner does not keep it.
  useEffect(() => {
    denied.current = ownerDenied;
    if (ownerDenied) pending.current = null;
  }, [ownerDenied]);

  useEffect(() => {
    let active = true;
    const flush = () => {
      const tap = pending.current;
      if (!active || !tap) return;
      const auth = useAuthStore.getState();
      const account = signedAccount(auth);
      if (tap.account && tap.account !== account) {
        pending.current = null;
        return;
      }
      if (auth.isInitializing) return;
      if (!account) {
        return;
      }
      tap.account = account;
      if (!auth.user.roles?.length) return;
      const { data } = tap;
      // Legacy unaddressed deliveries may only open an inbox.
      const inboxOnly = !data.userId && !data.recipientId && !data.recipientUserId;
      const route = routeOrInbox(data, auth.user.roles, account,
        { inboxOnly, currentRole: activeRole() });
      if (!route) {
        pending.current = null;
        return;
      }
      if (!navigationRef.isReady() || !navigationRef.getRootState()?.routeNames?.includes(route[0])) return;
      // Asked once per tap. It waits for a yes, so logout or another account still drops it.
      const opening = closesForms(route);
      const ask = () => {
        if (tap.asked) return;
        tap.asked = true;
        askToLeave(() => {
          if (pending.current !== tap) return;
          tap.mayLeave = true;
          flush();
        }, opening);
      };
      if (route[0] === 'Owner') {
        const owner = navigationRef.getRootState().routes?.find(item => item.name === 'Owner');
        const screens = owner?.state?.routeNames;
        if (!screens?.includes('Notifications')) {
          if (screens || denied.current) {
            // Registration only, or refused: the owner gate decides what is shown.
            pending.current = null;
            navigationRef.navigate('Owner');
          } else if (!owner && opening && !tap.mayLeave) {
            // Opening the owner side already leaves the customer or barber screen.
            ask();
          } else if (!owner && !tap.ownerOpened) {
            tap.ownerOpened = true;
            navigationRef.navigate('Owner');
          }
          // Otherwise the gate is still deciding. Its stack emits 'state' when it mounts.
          return;
        }
      }
      if (opening && !tap.mayLeave) {
        ask();
        return;
      }
      pending.current = null;
      navigationRef.navigate(...route);
      refreshBadge();
    };

    const receiveTap = response => {
      const key = responseKey(response);
      const data = response?.notification?.request?.content?.data;
      if (!active || !data || typeof key !== 'string' || !key || handled.current.has(key)) return;
      handled.current.add(key);
      if (handled.current.size > 100) handled.current.delete(handled.current.values().next().value);
      // Only consume this response. A later tap may already have replaced it in Expo.
      try {
        if (responseKey(Notifications.getLastNotificationResponse()) === key) {
          Notifications.clearLastNotificationResponse();
        }
      } catch { /* A live tap still works without a native response cache. */ }
      pending.current = { data, account: signedAccount(useAuthStore.getState()) };
      flush();
    };

    const unsubscribe = useAuthStore.subscribe(flush);
    const offReady = navigationRef.addListener('ready', flush);
    const offState = navigationRef.addListener('state', flush);
    const foreground = pushNotificationService.addNotificationReceivedListener(() => {
      if (active) refreshBadge();
    });
    const taps = pushNotificationService.addNotificationResponseListener(receiveTap);
    let last;
    try { last = Notifications.getLastNotificationResponse(); } catch { /* No cached response. */ }
    if (last) receiveTap(last);
    flush();
    return () => {
      active = false;
      unsubscribe();
      offReady();
      offState();
      foreground?.remove?.();
      taps?.remove?.();
    };
  }, []);
};

export default usePushNotificationHandler;
