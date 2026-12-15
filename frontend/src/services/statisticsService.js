import api from './api';

const authConfig = (token, params) => ({
  headers: { Authorization: `Bearer ${token}` },
  ...(params ? { params } : {}),
});

const statisticsService = {
  // Barber app: GET /api/barber/statistics
  getBarberStatistics: async (token, period = 'week') => {
    const response = await api.get(
      '/api/barber/statistics',
      authConfig(token, { period })
    );
    return response.data?.data;
  },

  // Owner app: GET /api/owner/barbers/:barberProfileId/statistics
  getOwnerBarberStatistics: async (token, barberProfileId, branchId, period = 'week') => {
    const response = await api.get(
      `/api/owner/barbers/${barberProfileId}/statistics`,
      authConfig(token, { branchId, period })
    );
    return response.data?.data;
  },

  // Owner app: GET /api/owner/statistics
  getSalonStatistics: async (token, branchId, period = 'week') => {
    const response = await api.get(
      '/api/owner/statistics',
      authConfig(token, { branchId, period })
    );
    return response.data?.data;
  },

  // Owner app: GET /api/owner/salons (to pick the branchId)
  getOwnerSalons: async (token) => {
    const response = await api.get('/api/owner/salons', authConfig(token));
    return response.data?.data?.salons || [];
  },
};

export const getErrorMessage = (error, fallback) =>
  error?.response?.data?.error?.message ||
  error?.response?.data?.message ||
  error?.message ||
  fallback;

export default statisticsService;
