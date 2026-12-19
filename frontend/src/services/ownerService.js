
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

  async getServices(token, branchId, page = 1) {
    const response = await api.get(OWNER_ENDPOINTS.getServices, {
      ...pricingConfig(token, branchId),
      params: { branchId, page, limit: 100 },
    });
    const data = readPage(response, 'services', page);
    if (!data.services.every(row => isId(row?._id) && typeof row.name === 'string' && Number.isFinite(row.price))) {
      throw new Error('Some services could not be verified. Please refresh.');
    }
    return data;
  },

  async getCategories(token, branchId) {
    const response = await api.get(OWNER_ENDPOINTS.getCategories, {
      ...pricingConfig(token, branchId),
      params: { branchId },
    });
    const rows = response.data?.data;
    if (response.data?.success !== true || !Array.isArray(rows) ||
        !rows.every(row => isId(row?._id) && typeof row.name === 'string' && row.name.trim())) {
      throw new Error('Unable to verify service categories.');
    }
    return rows;
  },

  async createService({ name, categoryId, price, durationMinutes }, token, branchId) {
    const config = pricingConfig(token, branchId);
    const body = { branchId, name: name.trim(), categoryId, price, durationMinutes };
    if (!isId(categoryId) || body.name.length < 3 || body.name.length > 100 ||
        !validPrice(price) || !Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 240) {
      throw new Error('Check the service details.');
    }
    const response = await api.post(OWNER_ENDPOINTS.createService, body, config);
    const saved = response.data?.data;
    if (response.data?.success !== true || !isId(saved?._id) || saved.name !== body.name ||
        saved.category?._id !== categoryId || saved.price !== price || saved.durationMinutes !== durationMinutes) {
      throw new Error('Could not confirm the new service.');
    }
    return saved;
  },

  async updateServicePrice(serviceId, price, token, branchId) {
    const config = pricingConfig(token, branchId, { serviceId });
    if (!validPrice(price)) throw new Error('Check the new price.');
    const response = await api.put(OWNER_ENDPOINTS.updateService(serviceId), { branchId, price }, config);
    const saved = response.data?.data;
    if (response.data?.success !== true || saved?._id !== serviceId || saved.price !== price) {
      throw new Error('Could not confirm the new price.');
    }
    return saved;
  },

  // P4-39: quieter upcoming days for one salon, with the server's suggested discount.
  async getDiscountSuggestions(token, branchId, days = 7) {
    const response = await api.get('/api/owner/discount-suggestions', {
      ...pricingConfig(token, branchId),
      params: { branchId, days },
    });
    const data = response.data?.data;
    if (response.data?.success !== true || data?.branchId !== branchId || !Array.isArray(data.suggestions) ||
        !Number.isFinite(data.thresholdPercent) || !data.suggestions.every(validSuggestion)) {
      throw new Error('Unexpected response. Please refresh.');
    }
    return data;
  },

  async acceptDiscountSuggestion(token, branchId, suggestionId, { serviceIds, discountPercentage }) {
    const config = pricingConfig(token, branchId, { serviceId: suggestionId });
    if (!Array.isArray(serviceIds) || !serviceIds.length || !serviceIds.every(isId) ||
        new Set(serviceIds).size !== serviceIds.length || !validDiscount(discountPercentage)) {
      throw new Error('Check the services and discount.');
    }
    const response = await api.patch(`/api/owner/discount-suggestions/${suggestionId}/accept`,
      { branchId, serviceIds, discountPercentage }, config);
    return decided(response, suggestionId, 'ACCEPTED');
  },

  async ignoreDiscountSuggestion(token, branchId, suggestionId) {
    const config = pricingConfig(token, branchId, { serviceId: suggestionId });
    const response = await api.patch(`/api/owner/discount-suggestions/${suggestionId}/ignore`, { branchId }, config);
    return decided(response, suggestionId, 'IGNORED');
  },

  // Owner services accept discountPercentage 0-70; 0 removes a discount.
  async updateServiceDiscount(serviceId, discountPercentage, token, branchId) {
    const config = pricingConfig(token, branchId, { serviceId });
    if (!Number.isInteger(discountPercentage) || discountPercentage < 0 || discountPercentage > 70) {
      throw new Error('Check the discount.');
    }
    const response = await api.put(OWNER_ENDPOINTS.updateService(serviceId), { branchId, discountPercentage }, config);
    const saved = response.data?.data;
    if (response.data?.success !== true || saved?._id !== serviceId || saved.discountPercentage !== discountPercentage) {
      throw new Error('Could not confirm the discount change.');
    }
    return saved;
  },

  async getPriceHistory(token, branchId, serviceId, page) {
    const response = await api.get(OWNER_ENDPOINTS.updateService(serviceId) + '/history', {
      ...pricingConfig(token, branchId, { serviceId }),
      params: { branchId, page, limit: 10 },
    });
    const data = readPage(response, 'history', page);
    if (data.serviceId !== serviceId || !data.history.every(row =>
      isId(row?._id) && Number.isFinite(row.newPrice) &&
      (row.oldPrice === null || Number.isFinite(row.oldPrice)))) {
      throw new Error('Unable to verify the price history.');
    }
    return data;
  },
};

const isId = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
const validPrice = price => Number.isFinite(price) && price >= 50 && price <= 50000;
const validDiscount = value => Number.isInteger(value) && value >= 1 && value <= 70;
const SUGGESTION_STATUS = ['PENDING', 'ACCEPTED', 'IGNORED', 'EXPIRED'];
const validSuggestion = row => isId(row?.suggestionId) && /^\d{4}-\d{2}-\d{2}$/.test(row.date) &&
  SUGGESTION_STATUS.includes(row.status) && Number.isFinite(row.occupancyPercent) &&
  Number.isFinite(row.suggestedDiscountPercent);
function decided(response, suggestionId, status) {
  const saved = response.data?.data;
  if (response.data?.success !== true || saved?.suggestionId !== suggestionId || saved.status !== status ||
      !validSuggestion(saved)) {
    throw new Error('Could not confirm the decision. Refresh to see the latest state.');
  }
  return saved;
}

function pricingConfig(token, branchId, target) {
  if (!token) throw new Error('Please sign in again.');
  if (!isId(branchId)) throw new Error('Choose a salon first.');
  if (target && !isId(target.serviceId)) throw new Error('Select a valid service.');
  return getAuthConfig(token);
}

function readPage(response, key, page) {
  const body = response.data;
  const data = body?.data;
  // The owner controller can return page as a query string.
  if (body?.success !== true || !Array.isArray(data?.[key]) || Number(data.page) !== page ||
      !Number.isSafeInteger(data.totalPages) || data.totalPages < 0) {
    throw new Error('Unexpected response. Please refresh.');
  }
  return data;
}

export default ownerService;
