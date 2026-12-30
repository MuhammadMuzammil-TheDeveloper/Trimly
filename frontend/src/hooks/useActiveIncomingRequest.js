import { useEffect, useState } from 'react';

import useBarberStore from '../store/useBarberStore';
import { serverNow } from '../utils/serverClock';

// Returns the pending booking request from the store while its hold
// timer is still running, plus the seconds left. The request is not
// cleared from the store when it expires (the dashboard card still
// shows "Expired"); it is simply reported as inactive here.
export default function useActiveIncomingRequest() {
  const request = useBarberStore((state) => state.incomingBookingRequest);
  const next = useBarberStore((state) => state.waitingRequests?.length);
  const clear = useBarberStore((state) => state.clearIncomingBookingRequest);
  const [now, setNow] = useState(serverNow());

  const expiresAt = request?.holdExpiresAt
    ? new Date(request.holdExpiresAt).getTime()
    : null;

  useEffect(() => {
    if (!expiresAt) return undefined;

    setNow(serverNow());

    if (expiresAt <= serverNow()) return undefined;

    const timer = setInterval(() => {
      setNow(serverNow());

      if (serverNow() >= expiresAt) {
        clearInterval(timer);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [expiresAt]);

  // When the shown request runs out and another is waiting, that one takes its place.
  const expired = !!expiresAt && expiresAt <= now;
  useEffect(() => {
    if (expired && next) clear();
  }, [expired, next, clear]);

  if (!request) {
    return { request: null, secondsLeft: 0 };
  }

  if (!expiresAt) {
    return { request, secondsLeft: null };
  }

  const secondsLeft = Math.max(0, Math.ceil((expiresAt - now) / 1000));

  return {
    request: secondsLeft > 0 ? request : null,
    secondsLeft,
  };
}
