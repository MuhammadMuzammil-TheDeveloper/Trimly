import api from './api';
import { supports } from '../utils/featureFlags';
import { readSalonStatistics } from '../utils/ownerAnalytics';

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
    // P4-45: the charts only use a reply that was checked against what was asked for.
    if (supports('m7Charts')) return readSalonStatistics(response.data, { branchId, period });
    return response.data?.data;
  },

  // Owner app: GET /api/owner/salons (to pick the branchId)
  getOwnerSalons: async (token) => {
    const response = await api.get('/api/owner/salons', authConfig(token));
    const salons = response.data?.data?.salons;
    // A missing list is an error, not proof of no salons (only checked with salon registration on).
    if (supports('salonOnboarding') && !Array.isArray(salons)) throw new Error('Unexpected response. Please refresh.');
    return salons || [];
  },
};

export const getErrorMessage = (error, fallback) =>
  error?.response?.data?.error?.message ||
  error?.response?.data?.message ||
  error?.message ||
  fallback;

export default statisticsService;
