
import { create } from 'zustand';
import { pickRisk } from '../utils/noShowRisk';

import useAuthStore from './useAuthStore';
import barberService from '../services/BarberService';

import { accountOf, karachiDate } from '../utils/bookingUtils';
import { requestId, requestQueue } from '../utils/incomingRequests';

let dashboardRead = 0;
let timelineRead = 0;
let todayRead = 0;
let activeRead = 0;
const session = () => useAuthStore.getState();
const isCurrent = owner => !!owner && !!session().token && accountOf(session()) === owner;

// Serialize changes. A lost response requires a fresh look at the server list.
async function changeBreak(set, get, send, matches) {
  const owner = accountOf(session());
  if (!isCurrent(owner) || get().breakLoading) return { success: false, error: 'Break change unavailable.' };
  set({ breakLoading: true });
  try {
    const reply = await send(session().token);
    if (!isCurrent(owner) || reply?.success !== true || !reply.data?._id || !matches(reply.data)) {
      throw new Error('Please check today’s breaks before trying again.');
    }
    return { success: true, message: reply.message };
  } catch (error) {
    const message = !error.response || error.response.status >= 500
      ? 'Change not confirmed. Check today’s breaks before trying again.'
      : getError(error, 'Could not change the break.');
    return { success: false, error: message };
  } finally {
    if (isCurrent(owner)) {
      await Promise.allSettled([get().fetchTodayBreaks(), get().fetchActiveBreak(), get().fetchDailyTimeline()]);
      if (isCurrent(owner)) set({ breakLoading: false });
    }
  }
}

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

    // P4-38: the server's no-show risk, kept for the barber's card
    ...pickRisk(b),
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
  // The last dashboard load: why it failed, and whether any load has worked for this account.
  dashboardError: '',
  dashboardLoaded: false,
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
  // The request to answer first is shown; the others wait their turn.
  waitingRequests: [],
  setIncomingBookingRequest: (booking) =>
    set((state) => {
      const rows = requestQueue([state.incomingBookingRequest, ...state.waitingRequests, booking]);
      return { incomingBookingRequest: rows[0] || booking, waitingRequests: rows.slice(1) };
    }),

  clearIncomingBookingRequest: (id) =>
    set((state) => {
      const gone = typeof id === 'string' ? id : requestId(state.incomingBookingRequest);
      const rows = requestQueue([state.incomingBookingRequest, ...state.waitingRequests]
        .filter((row) => requestId(row) !== gone));
      return { incomingBookingRequest: rows[0] || null, waitingRequests: rows.slice(1) };
    }),

  // Reads what the server still holds, for requests missed while the app was closed or offline.
  fetchPendingRequests: async () => {
    const owner = accountOf(session());
    if (!isCurrent(owner)) return;
    const held = () => [get().incomingBookingRequest, ...get().waitingRequests].filter(Boolean);
    const before = new Set(held().map(requestId));
    try {
      const reply = await barberService.getPendingRequests(session().token);
      const server = reply?.data?.requests;
      if (!isCurrent(owner) || reply?.success !== true || !Array.isArray(server)) return;
      // A request that arrived live while this was being read is kept as well.
      const rows = requestQueue([...server, ...held().filter((row) => !before.has(requestId(row)))]);
      set({ incomingBookingRequest: rows[0] || null, waitingRequests: rows.slice(1) });
    } catch {
      // The live connection still delivers new requests; the next return to the app tries again.
    }
  },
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
    const owner = accountOf(session());
    const seq = ++dashboardRead;
    const current = () => seq === dashboardRead && isCurrent(owner);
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

      if (!current()) return { success: false };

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
        dashboardError: '',
        dashboardLoaded: true,
      });

      return { success: true };
    } catch (error) {
      const message = getError(error, 'Unable to load dashboard.');
      // Only the newest read may say it failed; the list already shown stays.
      if (current()) set({ dashboardError: message });
      return {
        success: false,
        error: message,
      };
    } finally {
      if (current()) set({ dashboardLoading: false });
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
  // PUT /api/barber/profile, then read the profile again so the screen shows what the server saved.
  updateMyProfile: async (body) => {
    const token = useAuthStore.getState().token;
    if (!token) return { success: false, error: 'Authentication token not found.' };
    try {
      const res = await barberService.updateMyProfile(body, token);
      if (res?.success !== true) throw new Error('Could not confirm the change.');
    } catch (error) {
      // A lost reply may follow a saved change, so the caller is told to check before retrying.
      const unsure = !error.response || error.response.status >= 500;
      return {
        success: false,
        uncertain: unsure,
        error: unsure ? 'We could not confirm the change. Check your profile before saving again.'
          : getError(error, 'Unable to save your profile.'),
      };
    }
    const reloaded = await get().fetchMyProfile();
    return { success: true, refreshed: reloaded.success === true };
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
  fetchDailyTimeline: async (date = karachiDate()) => {
    const owner = accountOf(session());
    const seq = ++timelineRead;
    const current = () => seq === timelineRead && isCurrent(owner);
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

      if (!current()) return { success: false };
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

      if (current()) set({
        timelineError: message,
      });

      return {
        success: false,
        error: message,
      };
    } finally {
      if (current()) set({
        timelineLoading: false,
      });
    }
  },

  todayBreaks: null,
  todayBreaksError: null,
  startBreak: (minutes, reason, startTime) => changeBreak(set, get,
    token => barberService.startBreak(minutes, reason, token, startTime),
    data => data.durationMinutes === minutes && (!startTime || data.startTime === startTime)),

  removeBreak: item => {
    const found = get().todayBreaks?.breaks.find(row => row._id === item?._id);
    if (!item?._id || !found || found.status !== item.status || !['ACTIVE', 'UPCOMING'].includes(item.status)) {
      return { success: false, error: 'Refresh today’s breaks first.' };
    }
    return changeBreak(set, get, token => item.status === 'ACTIVE'
      ? barberService.endBreak(token) : barberService.cancelBreak(item._id, token),
    data => data._id === item._id);
  },

  fetchTodayBreaks: async () => {
    const owner = accountOf(session());
    if (!isCurrent(owner)) return;
    const seq = ++todayRead;
    try {
      const reply = await barberService.getTodayBreaks(session().token);
      if (seq !== todayRead || !isCurrent(owner)) return;
      const data = reply?.data;
      if (reply?.success !== true || !Array.isArray(data?.breaks) ||
          !Number.isFinite(data.limitMinutes) || !Number.isFinite(data.usedMinutes) ||
          data.breaks.some(row => !row?._id || !['ACTIVE', 'UPCOMING', 'ENDED'].includes(row.status))) {
        throw new Error('Unable to read today’s breaks.');
      }
      set({ todayBreaks: data, todayBreaksError: null });
    } catch (error) {
      if (seq === todayRead && isCurrent(owner)) {
        set({ todayBreaks: null, todayBreaksError: getError(error, 'Unable to load today’s breaks.') });
      }
    }
  },

  fetchActiveBreak: async () => {
    const owner = accountOf(session());
    if (!isCurrent(owner)) return;
    const seq = ++activeRead;
    try {
      const reply = await barberService.getActiveBreak(session().token);
      if (seq === activeRead && isCurrent(owner) && reply?.success === true) {
        set({ activeBreak: reply.data || null });
      }
    } catch { /* Keep the last known break if a refresh fails. */ }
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
      dashboardError: '',
      dashboardLoaded: false,
      activeBreak: null,
      todayBreaks: null,
      todayBreaksError: null,
      breakLoading: false,
      incomingBookingRequest: null,
      waitingRequests: [],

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

useAuthStore.subscribe?.((next, previous) => {
  if (accountOf(next) !== accountOf(previous) || (!next.token && previous.token)) {
    todayRead++;
    timelineRead++;
    activeRead++;
    useBarberStore.setState({ activeBreak: null, breakLoading: false, todayBreaks: null,
      todayBreaksError: null, dailyTimeline: null, timelineLoading: false, timelineError: null });
  }
});

// What the dashboard shows belongs to one barber. On sign-out or another account it is
// cleared and pending reads are dropped. A refreshed token keeps everything.
useAuthStore.subscribe?.((state, previous) => {
  if (accountOf(state) === accountOf(previous) && (state?.token || !previous?.token)) return;
  dashboardRead++;
  timelineRead++;
  todayRead++;
  activeRead++;
  useBarberStore.setState({
    appointments: [],
    stats: EMPTY_STATS,
    dashboardLoading: false,
    dashboardError: '',
    dashboardLoaded: false,
    dailyTimeline: null,
    timelineLoading: false,
    timelineError: null,
    activeBreak: null,
    breakLoading: false,
    todayBreaks: null,
    todayBreaksError: null,
    incomingBookingRequest: null,
    waitingRequests: [],
  });
});

export default useBarberStore;
