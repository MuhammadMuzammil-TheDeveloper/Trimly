
import { create } from 'zustand';

import useAuthStore from './useAuthStore';
import barberService from '../services/BarberService';

// Helpers
const getError = (error, fallback) =>
  error.response?.data?.error?.message ||
  error.response?.data?.message ||
  error.message ||
  fallback;

// Local date as YYYY-MM-DD
const getLocalDateString = (d = new Date()) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');

  return `${y}-${m}-${day}`;
};

// Build Date from booking date + time or ISO string
const toDateTime = (date, time) => {
  if (!time) return null;

  if (/^\d{1,2}:\d{2}$/.test(time)) {
    const [h, min] = time.split(':').map(Number);
    const [y, m, d] = (date || getLocalDateString())
      .split('-')
      .map(Number);

    return new Date(y, m - 1, d, h, min);
  }

  const parsed = new Date(time);

  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

// Normalize backend booking data for dashboard UI
const normalizeBooking = (b, requestedDate) => {
  const date = b.date || requestedDate;

  const start = toDateTime(date, b.startTime);
  const end = toDateTime(date, b.endTime);

  const services = Array.isArray(b.services) ? b.services : [];

  const serviceName =
    b.service?.name ||
    b.serviceName ||
    (services.length
      ? services.map((s) => s.name).filter(Boolean).join(' & ')
      : '') ||
    'Service';

  const duration =
    b.durationMinutes ||
    b.totalDuration ||
    (start && end
      ? Math.round((end - start) / 60000)
      : 30);

  return {
    _id: b._id || b.id || b.bookingId,
    appointmentCode: b.appointmentCode,
    startTime: start ? start.toISOString() : null,
    durationMinutes: duration,

    status: String(
      b.status?.name ||
      b.statusId?.name ||
      b.status ||
      ''
    ).toUpperCase(),

    customer: {
      name:
        b.customer?.name ||
        b.customerName ||
        b.customerId?.name ||
        'Customer',

      profilePhoto:
        b.customer?.profilePhoto ||
        b.customerId?.profilePhoto ||
        null,
    },

    service: {
      name: serviceName,
    },

    price: Number(
      b.totalPrice ?? b.totalAmount ?? b.price ?? 0
    ),
  };
};

const EMPTY_STATS = {
  total: 0,
  completed: 0,
  earnings: 0,
  weekly: [],
};

// Zustand Store
const useBarberStore = create((set, get) => ({
  // Dashboard state
  appointments: [],
  stats: EMPTY_STATS,
  isAvailable: true,
  dashboardLoading: false,
  activeBreak: null,
  breakLoading: false,

  barberProfile: null,
  barberProfileLoading: false,
  barberProfileError: null,
  // Incoming Booking Request Details
  bookingRequestDetails: null,
  bookingRequestLoading: false,
  bookingRequestError: null,
  // Reviews state
  reviews: [],
  reviewsStats: null,
  reviewsTotal: 0,
  reviewsPage: 1,
  reviewsLimit: 10,
  reviewsTotalPages: 1,
  reviewsLoading: false,
  reviewsLoadingMore: false,
  reviewsError: null,
  // Incoming Booking Notification
  incomingBookingRequest: null,
  // Incoming Booking Notification Actions
  setIncomingBookingRequest: (booking) =>
    set({ incomingBookingRequest: booking }),

  clearIncomingBookingRequest: () =>
    set({ incomingBookingRequest: null }),
  // Daily Timeline state
  dailyTimeline: null,
  timelineLoading: false,
  timelineError: null,

  // Schedule state
  schedule: [],
  scheduleLoading: false,
  scheduleError: null,

  // Schedule request state
  scheduleRequests: [],
  scheduleRequestsLoading: false,
  scheduleRequestSubmitting: false,
  scheduleRequestError: null,
  // Temporary Leave state
  leaves: [],
  leavesLoading: false,
  leaveSubmitting: false,
  leaveDeletingId: null,
  leaveError: null,
  // Set availability from logged-in barber profile
  setAvailable: (value) => {
    if (typeof value === 'boolean') {
      set({ isAvailable: value });
    }
  },

  // GET /api/barber/appointments/today
  fetchDashboard: async () => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({ dashboardLoading: true });

    try {
      const res = await barberService.getTodayAppointments(token);

      const date = res.data?.date || getLocalDateString();

      const appointments = (res.data?.appointments || [])
        .map((booking) => normalizeBooking(booking, date))
        .filter(
          (appointment) =>
            appointment._id && appointment.startTime
        );

      set({
        appointments,
        stats: computeStats(appointments),
      });

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: getError(error, 'Unable to load dashboard.'),
      };
    } finally {
      set({ dashboardLoading: false });
    }
  },

  // GET /api/barber/booking-requests/:bookingId
  fetchBookingRequestDetails: async (bookingId) => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({
      bookingRequestLoading: true,
      bookingRequestError: null,
      bookingRequestDetails: null,
    });

    try {
      const res = await barberService.getBookingRequestDetails(
        bookingId,
        token
      );

      const booking = res.data;

      set({
        bookingRequestDetails: booking,
      });

      return {
        success: true,
        data: booking,
      };
    } catch (error) {
      const message = getError(
        error,
        'Unable to load booking request details.'
      );

      set({
        bookingRequestError: message,
      });

      return {
        success: false,
        error: message,
      };
    } finally {
      set({
        bookingRequestLoading: false,
      });
    }
  },

  clearBookingRequestDetails: () => {
    set({
      bookingRequestDetails: null,
      bookingRequestError: null,
      bookingRequestLoading: false,
    });
  },
  fetchMyProfile: async () => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({
      barberProfileLoading: true,
      barberProfileError: null,
    });

    try {
      const res = await barberService.getMyProfile(token);

      const profile = res.data;

      set({
        barberProfile: profile,
      });

      return {
        success: true,
        data: profile,
      };
    } catch (error) {
      const message = getError(
        error,
        'Unable to load barber profile.'
      );

      set({
        barberProfileError: message,
      });

      return {
        success: false,
        error: message,
        code: error.response?.data?.error?.code || null,
      };
    } finally {
      set({
        barberProfileLoading: false,
      });
    }
  },
  // GET /api/barber/dashboard/timeline?date=YYYY-MM-DD
  fetchDailyTimeline: async (date = getLocalDateString()) => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({
      timelineLoading: true,
      timelineError: null,
    });

    try {
      const res = await barberService.getDailyTimeline(
        date,
        token
      );

      const timelineData = res.data;

      set({
        dailyTimeline: timelineData,
      });

      return {
        success: true,
        data: timelineData,
      };
    } catch (error) {
      const message = getError(
        error,
        'Unable to load daily timeline.'
      );

      set({
        timelineError: message,
      });

      return {
        success: false,
        error: message,
      };
    } finally {
      set({
        timelineLoading: false,
      });
    }
  },

  startBreak: async (durationMinutes, reason) => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return { success: false, error: 'Authentication token not found.' };
    }

    set({ breakLoading: true });

    try {
      const res = await barberService.startBreak(durationMinutes, reason, token);

      set({ activeBreak: res.data, breakLoading: false });

      // Refresh the timeline so the break shows on today's slots
      get().fetchDailyTimeline();

      return { success: true, message: res.message, data: res.data };
    } catch (error) {
      const errorMessage =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        error.message ||
        'Could not start break.';

      set({ breakLoading: false });

      return { success: false, error: errorMessage };
    }
  },

    fetchActiveBreak: async () => {
    const token = useAuthStore.getState().token;
    if (!token) return;

    try {
      const res = await barberService.getActiveBreak(token);
      set({ activeBreak: res.data || null });
    } catch (error) {
      // keep the current value if the request fails
    }
  },

  // GET /api/barber/schedule
  fetchSchedule: async () => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({
      scheduleLoading: true,
      scheduleError: null,
    });

    try {
      const res = await barberService.getSchedule(token);

      const schedule = Array.isArray(res.data)
        ? res.data
        : [];

      set({ schedule });

      return {
        success: true,
        data: schedule,
      };
    } catch (error) {
      const message = getError(
        error,
        'Unable to load barber schedule.'
      );

      set({ scheduleError: message });

      return {
        success: false,
        error: message,
      };
    } finally {
      set({ scheduleLoading: false });
    }
  },

  // POST /api/barber/schedule/send-request
  submitScheduleRequest: async (scheduleData) => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({
      scheduleRequestSubmitting: true,
      scheduleRequestError: null,
    });

    try {
      const res = await barberService.submitScheduleRequest(
        scheduleData,
        token
      );

      // Refresh request history
      await get().fetchScheduleRequests();

      return {
        success: true,
        message: res.message,
        data: res.data,
      };
    } catch (error) {
      const message = getError(
        error,
        'Unable to submit schedule request.'
      );

      set({ scheduleRequestError: message });

      return {
        success: false,
        error: message,
      };
    } finally {
      set({ scheduleRequestSubmitting: false });
    }
  },

  // GET /api/barber/schedule/my-requests
  fetchScheduleRequests: async () => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({
      scheduleRequestsLoading: true,
      scheduleRequestError: null,
    });

    try {
      const res = await barberService.getScheduleRequests(token);

      const requests = Array.isArray(res.data)
        ? res.data
        : Array.isArray(res.data?.requests)
          ? res.data.requests
          : [];

      set({ scheduleRequests: requests });

      return {
        success: true,
        data: requests,
      };
    } catch (error) {
      const message = getError(
        error,
        'Unable to load schedule request history.'
      );

      set({ scheduleRequestError: message });

      return {
        success: false,
        error: message,
      };
    } finally {
      set({ scheduleRequestsLoading: false });
    }
  },

  // GET /api/barber/leaves
  fetchLeaves: async () => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({
      leavesLoading: true,
      leaveError: null,
    });

    try {
      const res = await barberService.getLeaves(token);

      const leaves = Array.isArray(res.data)
        ? res.data
        : [];

      set({ leaves });

      return {
        success: true,
        data: leaves,
      };
    } catch (error) {
      const message = getError(
        error,
        'Unable to load leaves.'
      );

      set({ leaveError: message });

      return {
        success: false,
        error: message,
      };
    } finally {
      set({ leavesLoading: false });
    }
  },

  // POST /api/barber/leaves
  addLeave: async (leaveData) => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({
      leaveSubmitting: true,
      leaveError: null,
    });

    try {
      const res = await barberService.addLeave(
        leaveData,
        token
      );

      // Refresh leaves after successful creation
      await get().fetchLeaves();

      return {
        success: true,
        message: res.message,
        data: res.data,
      };
    } catch (error) {
      const message = getError(
        error,
        'Unable to add leave.'
      );

      set({ leaveError: message });

      return {
        success: false,
        error: message,
      };
    } finally {
      set({ leaveSubmitting: false });
    }
  },

  // DELETE /api/barber/leaves/:leaveId
  deleteLeave: async (leaveId) => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({
      leaveDeletingId: leaveId,
      leaveError: null,
    });

    try {
      const res = await barberService.deleteLeave(
        leaveId,
        token
      );

      set((state) => ({
        leaves: state.leaves.filter(
          (leave) => leave._id !== leaveId
        ),
      }));

      return {
        success: true,
        message: res.message,
      };
    } catch (error) {
      const message = getError(
        error,
        'Unable to remove leave.'
      );

      set({ leaveError: message });

      return {
        success: false,
        error: message,
      };
    } finally {
      set({ leaveDeletingId: null });
    }
  },

  // Clear leave error
  clearLeaveError: () => {
    set({ leaveError: null });
  },

  // Clear schedule errors
  clearScheduleError: () => {
    set({ scheduleError: null });
  },

  clearScheduleRequestError: () => {
    set({ scheduleRequestError: null });
  },

  // GET /api/reviews/barber?page=1&limit=10

  fetchBarberReviews: async (page = 1, append = false) => {
    const token = useAuthStore.getState().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    set({
      ...(append
        ? { reviewsLoadingMore: true }
        : { reviewsLoading: true }),

      reviewsError: null,
    });

    try {
      const res = await barberService.getBarberReviews(
        {
          page,
          limit: get().reviewsLimit,
        },
        token
      );

      const data = res.data;

      set((state) => ({
        reviews: append
          ? [...state.reviews, ...(data?.reviews || [])]
          : data?.reviews || [],

        reviewsStats: data?.stats || null,
        reviewsTotal: data?.total || 0,
        reviewsPage: data?.page || page,
        reviewsTotalPages: data?.totalPages || 1,
      }));

      return {
        success: true,
        data,
      };
    } catch (error) {
      const message = getError(
        error,
        'Unable to load reviews.'
      );

      set({
        reviewsError: message,
      });

      return {
        success: false,
        error: message,
      };
    } finally {
      set({
        reviewsLoading: false,
        reviewsLoadingMore: false,
      });
    }
  },

  // Reset store
  reset: () =>
    set({
      appointments: [],
      stats: EMPTY_STATS,
      isAvailable: true,
      dashboardLoading: false,
      activeBreak: null,
      breakLoading: false,
      incomingBookingRequest: null,

      bookingRequestDetails: null,
      bookingRequestLoading: false,
      bookingRequestError: null,

      dailyTimeline: null,
      timelineLoading: false,
      timelineError: null,

      schedule: [],
      scheduleLoading: false,
      scheduleError: null,

      scheduleRequests: [],
      scheduleRequestsLoading: false,
      scheduleRequestSubmitting: false,
      scheduleRequestError: null,

      leaves: [],
      leavesLoading: false,
      leaveSubmitting: false,
      leaveDeletingId: null,
      leaveError: null,

      reviews: [],
      reviewsStats: null,
      reviewsTotal: 0,
      reviewsPage: 1,
      reviewsLimit: 10,
      reviewsTotalPages: 1,
      reviewsLoading: false,
      reviewsLoadingMore: false,
      reviewsError: null,
    }),
}));

// Calculate dashboard stats
const computeStats = (appointments) => {
  const completed = appointments.filter(
    (a) => a.status === 'COMPLETED'
  );

  return {
    total: appointments.length,
    completed: completed.length,
    earnings: completed.reduce(
      (sum, a) => sum + (a.price || 0),
      0
    ),
    weekly: [],
  };
};

export default useBarberStore;
