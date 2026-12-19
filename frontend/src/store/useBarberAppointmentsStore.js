
import { create } from 'zustand';
import useAuthStore from './useAuthStore';
import barberService from '../services/BarberService';

// Extract bookings from API response
const extractBookings = (response) => {
  const payload = response?.data ?? response;

  if (Array.isArray(payload)) return payload;

  const data = payload?.data ?? payload;

  if (Array.isArray(data)) return data;

  return (
    data?.bookings ||
    data?.appointments ||
    data?.items ||
    data?.results ||
    []
  );
};

// Convert booking date + HH:mm into a local Date
const getBookingStartTime = (booking) => {
  const time = booking.startTime || booking.startAt;

  if (!time) return '';

  // Already a complete date/time
  if (time.includes('T')) {
    return time;
  }

  const dateValue = booking.bookingDate || booking.date;

  if (!dateValue) return '';

  const date = new Date(dateValue);

  if (Number.isNaN(date.getTime())) return '';

  const [hours, minutes] = time.split(':').map(Number);

  // Use the calendar date, then construct local time
  return new Date(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    hours,
    minutes
  ).toISOString();
};

// Normalize backend booking for the existing UI
const normalizeBooking = (booking, fallbackStatus = '') => {
  const services = Array.isArray(booking.services)
    ? booking.services
    : [];

  const customer = booking.customerId || booking.customer || {};

  const status =
    booking.statusId?.name ||
    booking.status?.name ||
    (typeof booking.status === 'string' ? booking.status : '') ||
    fallbackStatus;

  const serviceName =
    services.map((service) => service.name).filter(Boolean).join(', ') ||
    booking.service?.name ||
    booking.serviceName ||
    'Service';

  const durationMinutes =
    booking.totalDuration ||
    services.reduce(
      (total, service) => total + (service.durationMinutes || 0),
      0
    ) ||
    booking.durationMinutes ||
    30;

  return {
    ...booking,

    _id: booking._id || booking.id || booking.bookingId,

    startTime: getBookingStartTime(booking),

    durationMinutes,

    status: String(status).toUpperCase(),

    customer: {
      name: customer.name || 'Customer',
      profilePhoto:
        customer.profilePhoto ||
        customer.profileImage ||
        null,
    },

    service: {
      name: serviceName,
    },

    price:
      booking.totalAmount ??
      booking.totalPrice ??
      booking.price ??
      0,
  };
};

const getErrorMessage = (error) =>
  error.response?.data?.message ||
  error.message ||
  'Something went wrong';

let readNumber = 0;
const useBarberAppointmentsStore = create((set) => ({
  appointments: [],
  loading: false,
  actionId: null,

  // GET upcoming and completed appointments
  fetchAppointments: async () => {
    const read = ++readNumber;
    const { token, user } = useAuthStore.getState();
    const account = user?._id || user?.id;
    const current = () => {
      const auth = useAuthStore.getState();
      return read === readNumber && auth.isAuthenticated && account && (auth.user?._id || auth.user?.id) === account;
    };

    if (!token) {
      return {
        success: false,
        message: 'Authentication required',
      };
    }

    set({ loading: true });

    try {
      const [upcomingResponse, completedResponse] =
        await Promise.all([
          barberService.getUpcomingBookings(
            { page: 1, limit: 50 },
            token
          ),
          barberService.getCompletedBookings(
            { page: 1, limit: 50 },
            token
          ),
        ]);

      if (!current()) return { success: false };
      const upcoming = extractBookings(upcomingResponse);
      const completed = extractBookings(completedResponse);

      const normalized = [
        ...upcoming.map((booking) =>
          normalizeBooking(booking)
        ),
        ...completed.map((booking) =>
          normalizeBooking(booking, 'COMPLETED')
        ),
      ].filter((booking) => booking._id);

      // Remove duplicate bookings
      const uniqueAppointments = [
        ...new Map(
          normalized.map((booking) => [
            booking._id,
            booking,
          ])
        ).values(),
      ];

      uniqueAppointments.sort(
        (a, b) =>
          new Date(a.startTime) - new Date(b.startTime)
      );

      set({
        appointments: uniqueAppointments,
        loading: false,
      });

      return { success: true };
    } catch (error) {
      if (current()) set({ loading: false });

      return {
        success: false,
        message: getErrorMessage(error),
      };
    }
  },

  // Update booking status locally
  _setStatus: (id, status, updatedBooking = null) =>
    set((state) => ({
      appointments: state.appointments.map((appointment) =>
        appointment._id === id
          ? {
            ...appointment,
            ...(updatedBooking || {}),
            status,
          }
          : appointment
      ),
    })),

  reset: () => {
    readNumber++;
    set({
      appointments: [],
      loading: false,
      actionId: null,
    });
  },
}));

// One barber's bookings are never shown to the next account. A refreshed token keeps them.
const accountOf = state => state?.user?._id || state?.user?.id || null;
useAuthStore.subscribe?.((state, previous) => {
  if (accountOf(state) !== accountOf(previous) || (!state?.token && previous?.token)) {
    useBarberAppointmentsStore.getState().reset();
  }
});

export default useBarberAppointmentsStore;
