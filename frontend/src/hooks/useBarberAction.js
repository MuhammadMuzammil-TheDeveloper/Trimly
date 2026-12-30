import { useRef, useState } from 'react';
import { useNavigation } from '@react-navigation/native';
import { actionError, barberAction } from '../services/appointmentActions';
import useAuthStore from '../store/useAuthStore';
import useBarberStore from '../store/useBarberStore';
import useBarberAppointmentsStore from '../store/useBarberAppointmentsStore';
import { accountId } from '../utils/noticeRoute';
import { toast } from '../utils/toast';

export default function useBarberAction(id) {
  const navigation = useNavigation();
  const owner = useRef(accountId(useAuthStore.getState().user)).current;
  const activeId = useRef(id);
  activeId.current = id;
  const busy = useRef(false);
  const [working, setWorking] = useState(false);
  const current = () => owner && accountId(useAuthStore.getState().user) === owner &&
    activeId.current === id && navigation.isFocused();

  const run = async (action, input, onSaved) => {
    if (busy.current || !current()) return;
    busy.current = true;
    setWorking(true);
    try {
      const result = await barberAction(id, owner, action, input, current);
      if (current()) onSaved(result);
    } catch (error) {
      if (current()) toast.error(actionError(error), 5000);
    } finally {
      busy.current = false;
      if (accountId(useAuthStore.getState().user) === owner) {
        setWorking(false);
        useBarberAppointmentsStore.getState().fetchAppointments();
        useBarberStore.getState().fetchDashboard();
        // An answered request leaves the alert and its queue.
        useBarberStore.getState().fetchPendingRequests?.();
        // The server sends the barber no event for their own reject, completion or no-show.
        useBarberStore.getState().fetchDailyTimeline();
      }
    }
  };
  return { run, working, owner, current };
}
