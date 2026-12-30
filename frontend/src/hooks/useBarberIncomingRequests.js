import { useEffect } from 'react';
import { AppState } from 'react-native';

import { getBarberSocket } from '../services/barberSocket';
import useBarberStore from '../store/useBarberStore';

// Listens for new customer booking requests for the whole barber app,
// not just the dashboard. It keeps trying until the socket exists and
// re-attaches if the socket is replaced after a reconnect or re-login.
export default function useBarberIncomingRequests() {
  useEffect(() => {
    let socket = null;

    const onRequest = (booking) => {
      useBarberStore.getState().setIncomingBookingRequest(booking);
    };
    // Also asked on reconnect and on return to the app, when live events may have been missed.
    const restore = () => useBarberStore.getState().fetchPendingRequests?.();

    const detach = () => {
      socket?.off('booking:new-request', onRequest);
      socket?.off('booking:status-changed', restore);
      socket?.off('connect', restore);
      socket = null;
    };

    const sync = () => {
      const current = getBarberSocket();

      if (current === socket) return;

      detach();

      if (current) {
        socket = current;
        socket.on('booking:new-request', onRequest);
        socket.on('booking:status-changed', restore);
        socket.on('connect', restore);
      }
    };

    sync();
    restore();
    const resumed = AppState?.addEventListener?.('change', (state) => {
      if (state === 'active') restore();
    });
    const timer = setInterval(sync, 2000);

    return () => {
      clearInterval(timer);
      resumed?.remove?.();
      detach();
    };
  }, []);
}
