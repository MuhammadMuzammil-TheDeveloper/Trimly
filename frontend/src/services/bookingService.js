
import api from './api';

const getAuthConfig = (token) => ({
  headers: {
    Authorization: `Bearer ${token}`,
  },
});

// Normalize a single service ID or an array into an array.
// Booking data counts only when the server says the read succeeded.
const confirmed = (response) => {
  const body = response.data;
  if (body?.success !== true || !body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
    throw new Error('Could not verify the booking details.');
  }
  return body.data;
};

const normalizeServiceIds = (serviceIds) => {
  const ids = Array.isArray(serviceIds) ? serviceIds : [serviceIds];

  return ids.filter(Boolean);
};

// Serialize service IDs as a comma-separated string.
const serializeServiceIds = (serviceIds) =>
  normalizeServiceIds(serviceIds).join(',');

// Keep the server ranking inside each group. The salon list can omit disabled
// barbers, so only add recommendation-only rows that explicitly match the branch.
const groups = ['available', 'onBreak', 'onLeave'];
const profile = row => row?.barberProfileId || row?._id;

export function rankBarbers(rows, recommended, branchId) {
  if (!Array.isArray(rows)) throw new Error('Unable to read salon barbers.');
  const members = new Map();
  for (const row of rows) {
    const id = profile(row);
    if (id && (!row.currentBranchId || (row.currentBranchId._id || row.currentBranchId) === branchId)) {
      members.set(id, row);
    }
  }
  const ranked = new Map();
  for (const group of groups) {
    if (!Array.isArray(recommended?.[group])) continue;
    for (const row of recommended[group]) {
      const id = row?.barberId;
      const salon = row?.salon?.salonId;
      if (!id || ranked.has(id) || (salon && salon !== branchId)) continue;
      if (!members.has(id) && salon === branchId && group !== 'available') {
        members.set(id, { ...row, _id: id });
      }
      ranked.set(id, { group, row, order: ranked.size });
    }
  }
  return [...members].map(([id, barber]) => {
    const match = ranked.get(id);
    const availability = match?.row.availability;
    const currentBreak = barber.currentBreak || (match?.group === 'onBreak'
      ? { endTime: availability?.backAt, reason: availability?.reason } : null);
    const group = currentBreak ? 'onBreak' : barber.isAvailable === false ? 'onLeave'
      : match?.group || 'available';
    const bookable = !currentBreak && barber.isAvailable !== false &&
      (group === 'onLeave' ? availability?.isBookable === true : availability?.isBookable !== false);
    return { ...barber, group, isAvailable: bookable, currentBreak, recommendation: match?.row };
  }).sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group) ||
    (ranked.get(profile(a))?.order ?? Infinity) - (ranked.get(profile(b))?.order ?? Infinity));
}

// A held slot may take queue requests. A break or unknown state cannot.
export function slotOptions(data, barberId, date, branchId, serviceIds) {
  if (!Array.isArray(data?.availableSlots) ||
      data.barberId !== barberId || (branchId && data.branchId !== branchId) ||
      data.date !== date || (serviceIds && data.services && (!Array.isArray(data.services) ||
        data.services.length !== serviceIds.length || !serviceIds.every(id => data.services.some(s => s?.serviceId === id)))) ||
      (data.availableSlots.length > 0 && !['TIMER', 'OFF_PEAK'].includes(data.bookingFlow))) {
    throw new Error('Refresh this date to check available times.');
  }
  return data.availableSlots.filter(slot => slot && /^([01]\d|2[0-3]):[0-5]\d$/.test(slot.startTime) &&
    /^(?:([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(slot.endTime) && slot.startTime < slot.endTime).map(slot => {
    const canJoinQueue = data.bookingFlow === 'TIMER' && slot.isAvailable === false &&
      !slot.break && slot.unavailableReason === 'SLOT_IN_PROGRESS' && slot.canJoinQueue === true;
    const isAvailable = slot.isAvailable === true && !slot.unavailableReason && !slot.canJoinQueue && !slot.break;
    return { ...slot, bookingFlow: data.bookingFlow, isAvailable, canJoinQueue };
  });
}

const bookingService = {
  // Get barbers for a salon branch
  getSalonBarbers: async (branchId, token) => {
    const response = await api.get(
      `/api/customer/salons/${branchId}/barbers`,
      getAuthConfig(token)
    );

    return response.data.data;
  },

  // Get available dates for multiple selected services
  getAvailableDates: async (barberId, serviceIds, token) => {
    const response = await api.get(
      `/api/customer/barbers/${barberId}/available-dates`,
      {
        params: {
          serviceIds: serializeServiceIds(serviceIds),
          days: 30,
        },
        ...getAuthConfig(token),
      }
    );

    const data = response.data.data;
    if (response.data.success !== true || data?.barberId !== barberId || !Array.isArray(data.availableDates)) {
      throw new Error('Could not verify the available dates.');
    }
    return data;
  },

  // P4-37: free slots for this selection, least busy first (server ranking)
  getSuggestedSlots: async (barberId, date, serviceIds, token, limit = 5) => {
    const response = await api.get(`/api/customer/barbers/${barberId}/suggested-slots`, {
      params: { date, serviceIds: serializeServiceIds(serviceIds), limit },
      ...getAuthConfig(token),
    });
    if (response.data?.success !== true || !response.data.data) throw new Error('Could not load suggested times.');
    return response.data.data;
  },

  // Recommended barbers grouped by availability; narrowed to one salon
  getRecommendedBarbers: async (branchId, token) => {
    const response = await api.get('/api/customer/me/recommended-barbers', {
      params: { branchId, limit: 20 },
      ...getAuthConfig(token),
    });

    return response.data.data;
  },

  // Ask to be told when a barber's current break ends
  remindWhenBreakEnds: async (barberProfileId, token) => {
    const response = await api.post(
      `/api/customer/barbers/${barberProfileId}/break-reminder`,
      {},
      getAuthConfig(token)
    );

    return response.data;
  },

  // All bookings, including a visit that has already started today
  getAllBookings: async (token, page = 1, limit = 20) => {
    const response = await api.get('/api/bookings', {
      params: { page, limit },
      ...getAuthConfig(token),
    });

    return response.data.data;
  },

  // The current queue place. data is null when the customer is not queued.
  getMyQueue: async (token) => {
    const response = await api.get('/api/bookings/queue', getAuthConfig(token));

    return response.data;
  },

  leaveQueue: async (queueId, token) => {
    const response = await api.delete(`/api/bookings/queue/${queueId}`, getAuthConfig(token));

    return response.data;
  },

  // Get available time slots for multiple selected services
  getAvailableSlots: async (barberId, date, serviceIds, token) => {
    const response = await api.get(
      `/api/customer/barbers/${barberId}/available-slots`,
      {
        params: {
          date,
          serviceIds: serializeServiceIds(serviceIds),
        },
        ...getAuthConfig(token),
      }
    );

    if (response.data.success !== true) throw new Error('Could not verify available slots.');
    return response.data.data;
  },

  // Create a booking with multiple services
  createBooking: async (bookingData, token) => {
    const response = await api.post(
      '/api/bookings',
      bookingData,
      getAuthConfig(token)
    );

    return response.data;
  },

  // P4-31: server-priced discount for spending points on this exact selection (5 minutes, single use)
  getBookingQuote: async ({ barberProfileId, serviceIds, date, startTime, redeemPoints }, token) => {
    const response = await api.post('/api/bookings/quote',
      { barberProfileId, serviceIds: normalizeServiceIds(serviceIds), date, startTime, redeemPoints },
      getAuthConfig(token));
    if (response.data?.success !== true || !response.data.data) throw new Error('The discount could not be checked.');
    return response.data.data;
  },

  // Get one of the signed-in customer's bookings
  getBooking: async (bookingId, token) => {
    const response = await api.get(`/api/bookings/${bookingId}`, getAuthConfig(token));

    return confirmed(response);
  },

  // Get the current status of a booking
  getBookingStatus: async (bookingId, token) => {
    const response = await api.get(
      `/api/bookings/${bookingId}/status`,
      getAuthConfig(token)
    );

    return response.data.data;
  },

  // Get upcoming bookings
  getUpcomingBookings: async (token, page = 1, limit = 10) => {
    const response = await api.get('/api/bookings/upcoming', {
      params: { page, limit },
      ...getAuthConfig(token),
    });

    return response.data.data;
  },

  // Get past bookings
  getPastBookings: async (token, page = 1, limit = 10) => {
    const response = await api.get('/api/bookings/past', {
      params: { page, limit },
      ...getAuthConfig(token),
    });

    return confirmed(response);
  },

  // Customer cancellation. The preview calls change nothing.
  getCancellationEligibility: async (bookingId, token) => {
    const response = await api.get(
      `/api/bookings/${bookingId}/cancellation-eligibility`,
      getAuthConfig(token)
    );

    return response.data;
  },

  getRefundEstimate: async (bookingId, token) => {
    const response = await api.get(
      `/api/bookings/${bookingId}/calculate-refund`,
      getAuthConfig(token)
    );

    return response.data;
  },

  cancelBooking: async (bookingId, reason, token) => {
    const response = await api.patch(
      `/api/bookings/${bookingId}/cancel`,
      { reason },
      getAuthConfig(token)
    );

    return response.data;
  },

  getRefundStatus: async (bookingId, token) => {
    const response = await api.get(
      `/api/bookings/${bookingId}/refund-status`,
      getAuthConfig(token)
    );

    return response.data;
  },

  // Pay the booking deposit
  payForBooking: async (bookingId, token) => {
    const response = await api.patch(
      `/api/bookings/${bookingId}/pay`,
      {},
      getAuthConfig(token)
    );

    return response.data;
  },
};

export default bookingService;
