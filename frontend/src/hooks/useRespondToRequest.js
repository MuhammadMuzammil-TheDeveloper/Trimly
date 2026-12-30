import { useRef, useState } from 'react';
import { actionError, barberAction } from '../services/appointmentActions';
import useAuthStore from '../store/useAuthStore';
import useBarberStore from '../store/useBarberStore';
import useBarberAppointmentsStore from '../store/useBarberAppointmentsStore';
import { accountId } from '../utils/noticeRoute';
import { toast } from '../utils/toast';

// Accept or reject from the request sheet, through the same checked action as the request screens.
export default function useRespondToRequest() {
  const busy = useRef(false);
  const [working, setWorking] = useState('');

  const respond = async (id, action, reason) => {
    const owner = accountId(useAuthStore.getState().user);
    if (busy.current || !owner || !id) return;
    busy.current = true;
    setWorking(action);
    const current = () => accountId(useAuthStore.getState().user) === owner;
    try {
      await barberAction(id, owner, action, { status: 'PENDING_BARBER', reason }, current);
      if (!current()) return;
      useBarberStore.getState().clearIncomingBookingRequest(id);
      toast.success(action === 'ACCEPT' ? 'Accepted. Waiting for the deposit.' : 'Request rejected.');
    } catch (error) {
      if (!current()) return;
      toast.error(actionError(error), 5000);
      // It may have expired or been answered elsewhere.
      useBarberStore.getState().fetchPendingRequests();
    } finally {
      busy.current = false;
      setWorking('');
      if (current()) {
        useBarberAppointmentsStore.getState().fetchAppointments();
        useBarberStore.getState().fetchDashboard();
        useBarberStore.getState().fetchDailyTimeline();
      }
    }
  };
  return { respond, working };
}
