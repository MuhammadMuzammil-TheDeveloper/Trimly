import { useEffect } from 'react';
import { Vibration } from 'react-native';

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
      Vibration.vibrate([0, 300, 150, 300]);
    };

    const detach = () => {
      socket?.off('booking:new-request', onRequest);
      socket = null;
    };

    const sync = () => {
      const current = getBarberSocket();

      if (current === socket) return;

      detach();

      if (current) {
        socket = current;
        socket.on('booking:new-request', onRequest);
      }
    };

    sync();
    const timer = setInterval(sync, 2000);

    return () => {
      clearInterval(timer);
      detach();
    };
  }, []);
}
