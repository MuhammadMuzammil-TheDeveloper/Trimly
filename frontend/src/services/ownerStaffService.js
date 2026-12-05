
import api from '../services/api';

const authConfig = (token) => ({
  headers: {
    Authorization: `Bearer ${token}`,
  },
});

const ownerStaffService = {
  getBarbers: async (token, params = {}) => {
    const response = await api.get('/api/owner/barbers', {
      ...authConfig(token),
      params: {
        page: 1,
        limit: 10,
        ...params,
      },
    });

    return response.data;
  },

  addBarber: async (token, payload) => {
    const response = await api.post(
      '/api/owner/barbers/add',
      payload,
      authConfig(token)
    );

    return response.data;
  },

  removeBarber: async (token, barberProfileId, payload) => {
    const response = await api.patch(
      `/api/owner/barbers/${barberProfileId}/remove`,
      payload,
      authConfig(token)
    );

    return response.data;
  },

  getBarberDetails: async (token, barberProfileId) => {
    const response = await api.get(
      `/api/owner/barbers/${barberProfileId}`,
      authConfig(token)
    );

    return response.data;
  },

  getBarberSchedule: async (token, barberProfileId) => {
    const response = await api.get(
      `/api/owner/barbers/${barberProfileId}/schedule`,
      authConfig(token)
    );

    return response.data;
  },

  setBarberSchedule: async (token, barberProfileId, payload) => {
    const response = await api.post(
      `/api/owner/barbers/${barberProfileId}/schedule`,
      payload,
      authConfig(token)
    );

    return response.data;
  },

  reviewScheduleRequest: async (token, requestId, payload) => {
    const response = await api.patch(
      `/api/owner/schedule/approve-request/${requestId}`,
      payload,
      authConfig(token)
    );

    return response.data;
  },

  getBarberBookings: async (token, barberProfileId, params = {}) => {
    const response = await api.get(
      `/api/owner/barbers/${barberProfileId}/bookings`,
      {
        ...authConfig(token),
        params: {
          page: 1,
          limit: 10,
          ...params,
        },
      }
    );

    return response.data;
  },
};

export default ownerStaffService;
