import { useEffect, useMemo, useState } from 'react';
import useAuthStore from '../store/useAuthStore';
import useBarberStore from '../store/useBarberStore';
import { karachiTime } from '../utils/bookingUtils';
import { serverNow } from '../utils/serverClock';
import { breakState, chronological, secondsLeft } from '../utils/barberSchedule';

export default function useBarberDashboard(navigation) {
  const { user } = useAuthStore();
  const {
    appointments, dashboardLoading, dashboardError, dashboardLoaded, fetchDashboard, setAvailable,
    dailyTimeline, timelineLoading, timelineError, fetchDailyTimeline, activeBreak, fetchActiveBreak,
    incomingBookingRequest: request, clearIncomingBookingRequest, barberProfile, fetchMyProfile,
  } = useBarberStore();

  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(serverNow());

  useEffect(() => {
    if (!request?.holdExpiresAt) return;
    setNow(serverNow());
    const timer = setInterval(() => setNow(serverNow()), 1000);
    return () => clearInterval(timer);
  }, [request?.holdExpiresAt]);

  useEffect(() => {
    setAvailable(user?.barberProfile?.isAvailable);
    fetchDashboard();
    fetchDailyTimeline();
    fetchActiveBreak();
  }, [user?.barberProfile?.isAvailable, setAvailable, fetchDashboard, fetchDailyTimeline, fetchActiveBreak]);

  // New requests are received globally (useBarberIncomingRequests)
  // so they also reach the barber on other screens.

  // The availability switch shows what the owner set; it is read with the barber's own profile.
  useEffect(() => {
    fetchMyProfile?.();
  }, [fetchMyProfile]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([fetchDashboard(), fetchDailyTimeline(), fetchActiveBreak(), fetchMyProfile?.()]);
    } finally {
      setRefreshing(false);
    }
  };

  const sorted = useMemo(() => chronological(appointments), [appointments]);
  // A failed first load is not an empty day: the counts are unknown.
  const unknown = !!dashboardError && !dashboardLoaded;
  const { onBreak, canBreak } = breakState(activeBreak, dailyTimeline, karachiTime());
  const left = request ? secondsLeft(request.holdExpiresAt, now) : 0;

  const reviewRequest = () => {
    const bookingId = request.bookingId || request._id;
    if (!bookingId) return;
    navigation.navigate('BookingRequestDetails', { bookingId });
    clearIncomingBookingRequest();
  };

  const openAppointment = appointment => navigation.navigate('Appointments', {
    screen: 'AppointmentDetails', initial: false,
    params: { appointmentId: appointment._id || appointment.id },
  });

  return {
    user, sorted, dashboardLoading, dashboardError, unknown, fetchDashboard, refreshing,
    onRefresh, dailyTimeline, timelineLoading, timelineError, fetchDailyTimeline,
    activeBreak, onBreak, canBreak, barberProfile, request, left, reviewRequest, openAppointment,
  };
}
