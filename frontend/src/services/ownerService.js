
import api from './api';

const OWNER_ENDPOINTS = {
  todaySchedule: null,
  reviews: null,
  staff: null,
  pendingApplications: null,
  addBarber: null,
  approveApplication: null,
  declineApplication: null,

  createService: '/api/owner/services',
  getServices: '/api/owner/services',
  getCategories: '/api/owner/categories',
  updateService: (serviceId) => `/api/owner/services/${serviceId}`,
};

const getAuthConfig = (token) => ({
  headers: {
    Authorization: `Bearer ${token}`,
  },
});

const extractList = (response, keys = []) => {
  const data = response?.data?.data;

  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;

  for (const key of keys) {
    if (Array.isArray(data?.[key])) return data[key];
  }

  return [];
};

const requestList = async (endpoint, token, keys = []) => {
  if (!endpoint) {
    return { configured: false, data: [] };
  }

  const response = await api.get(endpoint, getAuthConfig(token));

  return {
    configured: true,
    data: extractList(response, keys),
  };
};

const ownerService = {
  getTodaySchedule: () =>
    requestList(OWNER_ENDPOINTS.todaySchedule, null, ['appointments']),

  getReviews: () =>
    requestList(OWNER_ENDPOINTS.reviews, null, ['reviews']),

  getStaff: async (token) =>
    requestList(OWNER_ENDPOINTS.staff, token, ['barbers', 'staff']),

  getPendingApplications: async (token) =>
    requestList(OWNER_ENDPOINTS.pendingApplications, token, [
      'applications',
      'requests',
    ]),

  addBarber: async (phone, token) => {
    if (!OWNER_ENDPOINTS.addBarber) {
      throw new Error('Add Barber endpoint is not configured yet.');
    }

    return api.post(
      OWNER_ENDPOINTS.addBarber,
      { phone },
      getAuthConfig(token)
    );
  },

  approveApplication: async (applicationId, token) => {
    if (!OWNER_ENDPOINTS.approveApplication) {
      throw new Error('Approve endpoint is not configured yet.');
    }

    return api.patch(
      `${OWNER_ENDPOINTS.approveApplication}/${applicationId}`,
      {},
      getAuthConfig(token)
    );
  },

  declineApplication: async (applicationId, token) => {
    if (!OWNER_ENDPOINTS.declineApplication) {
      throw new Error('Decline endpoint is not configured yet.');
    }

    return api.patch(
      `${OWNER_ENDPOINTS.declineApplication}/${applicationId}`,
      {},
      getAuthConfig(token)
    );
  },

  getServices: async (token) => {
    if (!token) throw new Error('Authentication token is missing.');

    const response = await api.get(OWNER_ENDPOINTS.getServices, {
      ...getAuthConfig(token),
      params: { page: 1, limit: 100 },
    });

    return response.data;
  },

  getCategories: async (token) => {
    if (!token) throw new Error('Authentication token is missing.');

    const response = await api.get(
      OWNER_ENDPOINTS.getCategories,
      getAuthConfig(token)
    );

    return response.data;
  },

  createService: async (payload, token) => {
    if (!token) throw new Error('Authentication token is missing.');

    const response = await api.post(
      OWNER_ENDPOINTS.createService,
      payload,
      getAuthConfig(token)
    );

    return response.data;
  },

  updateServicePrice: async (serviceId, price, token) => {
    if (!token) throw new Error('Authentication token is missing.');

    const response = await api.put(
      OWNER_ENDPOINTS.updateService(serviceId),
      { price },
      getAuthConfig(token)
    );

    return response.data;
  },
};

export default ownerService;
