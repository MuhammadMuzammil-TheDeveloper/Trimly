import { useEffect, useMemo, useState } from 'react';
import useBarberAppointmentsStore from '../store/useBarberAppointmentsStore';
import { appointmentAction, appointmentTabs } from '../utils/barberSchedule';

export default function useBarberAppointments(navigation) {
  const {
    appointments,
    loading,
    actionId,
    error,
    loaded,
    fetchAppointments,
  } = useBarberAppointmentsStore();
  // A failed first load is not an empty list: nothing is known about the counts.
  const unknown = !!error && !loaded;

  const [tab, setTab] = useState('upcoming');
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    fetchAppointments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);

    try {
      await fetchAppointments();
    } finally {
      setRefreshing(false);
    }
  };

  const { upcoming, completed } = useMemo(() => appointmentTabs(appointments), [appointments]);
  const list = tab === 'upcoming' ? upcoming : completed;

  const openDetails = (id) => {
    navigation.navigate('AppointmentDetails', {
      appointmentId: id,
    });
  };

  const openAction = item => {
    const action = appointmentAction(item.status);
    if (action === 'review') navigation.navigate('BookingRequestDetails', { bookingId: item._id });
    else if (action) navigation.navigate('ServiceInProgress', { booking: item });
  };

  return {
    loading, actionId, error, unknown, fetchAppointments, tab, setTab,
    refreshing, onRefresh, upcoming, completed, list, openDetails, openAction,
  };
}
