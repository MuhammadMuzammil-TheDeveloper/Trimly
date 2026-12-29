
import api from './api';

const extractSalons = (response) => {
  const payload = response?.data?.data;

  if (Array.isArray(payload)) return payload;

  if (Array.isArray(payload?.salons)) return payload.salons;
  if (Array.isArray(payload?.branches)) return payload.branches;
  if (Array.isArray(payload?.results)) return payload.results;
  if (Array.isArray(payload?.items)) return payload.items;

  return [];
};

const salonService = {
  // P4-36: salons, barbers (with availability groups) and services for this customer
  getRecommendations: async (token, limit = 6) => {
    const response = await api.get('/api/customer/me/recommendations', {
      params: { limit },
      headers: { Authorization: `Bearer ${token}` },
      // Ranking every salon takes several seconds, longer than the usual limit allows.
      timeout: 30000,
    });
    if (response.data?.success !== true || !response.data.data) throw new Error('Could not load recommendations.');
    return response.data.data;
  },

  getSalons: async (token) => {
    const response = await api.get('/api/customer/salons', {
      headers: { Authorization: `Bearer ${token}` },
    });

    return extractSalons(response);
  },

  getNearbySalons: async ({ latitude, longitude, radius = 5 }, token) => {
    const response = await api.get('/api/customer/salons/nearby', {
      params: { latitude, longitude, radius },
      headers: { Authorization: `Bearer ${token}` },
    });

    return extractSalons(response);
  },

  getSalonsByArea: async (area, token) => {
    const response = await api.get('/api/customer/salons/filter/area', {
      params: { area },
      headers: { Authorization: `Bearer ${token}` },
    });

    return extractSalons(response);
  },

  searchSalons: async (searchText, token) => {
    const response = await api.get('/api/customer/salons/search', {
      params: { q: searchText },
      headers: { Authorization: `Bearer ${token}` },
    });

    return extractSalons(response);
  },

  getSalonDetails: async (branchId, token) => {
    const response = await api.get(`/api/customer/salons/${branchId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    return response.data.data;
  },

  getSalonServices: async (branchId, token) => {
    const response = await api.get(
      `/api/customer/salons/${branchId}/services`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );

    return response.data.data;
  },

  // Opening hours as customers see them: { salonId, salonName, openingHours: [{ dayOfWeek, openTime, closeTime, isClosed }] }.
  // Answers 404 while a salon has none.
  getSalonOpeningHours: async (branchId, token) => {
    const response = await api.get(`/api/customer/salons/${branchId}/opening-hours`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    return response.data.data;
  },

  getSalonBarbers: async (branchId, token) => {
    const response = await api.get(
      `/api/customer/salons/${branchId}/barbers`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );

    return response.data.data;
  },
};

export default salonService;
