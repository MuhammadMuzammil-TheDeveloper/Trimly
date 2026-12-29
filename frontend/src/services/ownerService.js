import getAuthConfig from './authConfig';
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
    // No category chosen: the server files the service under the salon's default "General" category.
    const body = { branchId, name: name.trim(), ...(categoryId != null && { categoryId }), price, durationMinutes };
    if ((categoryId != null && !isId(categoryId)) || body.name.length < 3 || body.name.length > 100 ||
        !validPrice(price) || !Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 240) {
      throw new Error('Check the service details.');
    }
    const response = await api.post(OWNER_ENDPOINTS.createService, body, config);
    const saved = response.data?.data;
    if (response.data?.success !== true || !isId(saved?._id) || saved.name !== body.name ||
        !isId(saved.category?._id) || (categoryId != null && saved.category._id !== categoryId) || saved.price !== price || saved.durationMinutes !== durationMinutes) {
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

  // The server keeps the record (soft delete) and takes it off the salon's menu.
  async deleteService(serviceId, token, branchId) {
    const config = pricingConfig(token, branchId, { serviceId });
    const response = await api.delete(OWNER_ENDPOINTS.updateService(serviceId), { ...config, params: { branchId } });
    if (response.data?.success !== true || response.data?.data?.serviceId !== serviceId) {
      throw new Error('Could not confirm the deletion.');
    }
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

  async acceptDiscountSuggestion(token, branchId, suggestionId, { serviceIds, discountPercentage, startTime, endTime }) {
    const config = pricingConfig(token, branchId, { serviceId: suggestionId });
    if (!Array.isArray(serviceIds) || !serviceIds.length || !serviceIds.every(isId) ||
        new Set(serviceIds).size !== serviceIds.length || !validDiscount(discountPercentage) ||
        !validWindow(startTime, endTime)) {
      throw new Error('Check the services, discount and times.');
    }
    // No window means the whole day; the server then gets no times at all.
    const response = await api.patch(`/api/owner/discount-suggestions/${suggestionId}/accept`,
      { branchId, serviceIds, discountPercentage, ...(startTime && { startTime, endTime }) }, config);
    return decided(response, suggestionId, 'ACCEPTED');
  },

  async ignoreDiscountSuggestion(token, branchId, suggestionId) {
    const config = pricingConfig(token, branchId, { serviceId: suggestionId });
    const response = await api.patch(`/api/owner/discount-suggestions/${suggestionId}/ignore`, { branchId }, config);
    return decided(response, suggestionId, 'IGNORED');
  },

  // The owner also works as a barber in this salon, on the same account.
  async enableBarberMode(token, branchId) {
    const response = await api.post('/api/owner/barber-mode', { branchId }, pricingConfig(token, branchId));
    const data = response.data?.data;
    if (response.data?.success !== true || data?.branchId !== branchId || !Array.isArray(data.roles) ||
        !data.roles.includes('BARBER') || !data.roles.includes('SALON_OWNER')) {
      throw new Error('Could not confirm the change. Please refresh.');
    }
    return data;
  },

  // Schedule change requests that barbers sent to this salon's owner.
  async getScheduleRequests(token, branchId) {
    const response = await api.get('/api/owner/schedule/requests', {
      ...pricingConfig(token, branchId),
      params: { branchId },
    });
    const data = response.data?.data;
    if (response.data?.success !== true || data?.branchId !== branchId || !Array.isArray(data.requests) ||
        !data.requests.every(row => validScheduleRequest(row))) {
      throw new Error('Unexpected response. Please refresh.');
    }
    return data;
  },

  // Every listed day is decided: approvedDays and rejectedDays together cover the request.
  async reviewScheduleRequest(token, branchId, requestId, { approvedDays, rejectedDays }) {
    const config = pricingConfig(token, branchId, { serviceId: requestId });
    const approved = approvedDays || [], rejected = rejectedDays || [];
    const all = [...approved, ...rejected];
    if (!all.length || new Set(all).size !== all.length || !all.every(day => WEEK.includes(day))) {
      throw new Error('Choose approve or reject for each day.');
    }
    const response = await api.patch(`/api/owner/schedule/approve-request/${requestId}`,
      { branchId, approvedDays: approved, rejectedDays: rejected }, config);
    const saved = response.data?.data;
    if (response.data?.success !== true || saved?._id !== requestId || !saved.reviewedAt) {
      throw new Error('Could not confirm the decision. Refresh to see the latest state.');
    }
    return saved;
  },

  // P4-39: dated discounts. Times are Karachi time; the start is included and the end is not.
  async listDiscounts(token, branchId, { status, source, page = 1, limit = 20 } = {}) {
    const response = await api.get('/api/owner/discounts', {
      ...pricingConfig(token, branchId),
      params: { branchId, ...(status && { status }), ...(source && { source }), page, limit },
    });
    const data = response.data?.data;
    if (response.data?.success !== true || data?.branchId !== branchId || !Array.isArray(data.discounts) ||
        !Number.isInteger(data.total) || data.page !== page || !data.discounts.every(row => validDiscountRow(row, branchId))) {
      throw new Error('Unexpected response. Please refresh.');
    }
    return data;
  },

  // An empty serviceIds list is not sent: the owner must choose "all services" on purpose (allServices).
  async createDiscount(token, branchId, { serviceIds, allServices, date, startTime, endTime, discountPercentage }) {
    const config = pricingConfig(token, branchId);
    const chosen = Array.isArray(serviceIds) && serviceIds.length > 0 && serviceIds.every(isId) &&
      new Set(serviceIds).size === serviceIds.length;
    if ((!chosen && allServices !== true) || (chosen && allServices === true) || !validDay(date) ||
        !validDiscount(discountPercentage) || !validWindow(startTime, endTime)) {
      throw new Error('Check the services, date, times and discount.');
    }
    const response = await api.post('/api/owner/discounts', {
      branchId, date, discountPercentage,
      ...(chosen && { serviceIds }),
      ...(startTime && { startTime, endTime }),
    }, config);
    const saved = response.data?.data;
    if (response.data?.success !== true || !validDiscountRow(saved, branchId) || saved.date !== date ||
        saved.discountPercentage !== discountPercentage || saved.status === 'CANCELLED') {
      throw new Error('Could not confirm the discount. Refresh to see the latest state.');
    }
    return saved;
  },

  async cancelDiscount(token, branchId, discountId) {
    const config = pricingConfig(token, branchId, { serviceId: discountId });
    const response = await api.patch(`/api/owner/discounts/${discountId}/cancel`, { branchId }, config);
    const saved = response.data?.data;
    if (response.data?.success !== true || !validDiscountRow(saved, branchId) || saved.discountId !== discountId ||
        saved.status !== 'CANCELLED') {
      throw new Error('Could not confirm the cancellation. Refresh to see the latest state.');
    }
    return saved;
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
const WEEK = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const validScheduleRequest = row => isId(row?.requestId) && isId(row.barberProfileId) &&
  Number.isFinite(Date.parse(row.effectiveDate)) && Array.isArray(row.days) && row.days.length > 0 &&
  new Set(row.days.map(day => day?.dayOfWeek)).size === row.days.length &&
  row.days.every(day => WEEK.includes(day?.dayOfWeek) && typeof day.isWorkingDay === 'boolean');
const validDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z')) &&
  new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const validClock = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
// Both times or neither; the end must be later than the start.
const validWindow = (start, end) => (start === undefined || start === null || start === '') && (end === undefined || end === null || end === '')
  ? true : validClock(start) && validClock(end) && start < end;
const DISCOUNT_STATUS = ['UPCOMING', 'ACTIVE', 'EXPIRED', 'CANCELLED'];
const validDiscountRow = (row, branchId) => isId(row?.discountId) && row.branchId === branchId && validDay(row.date) &&
  DISCOUNT_STATUS.includes(row.status) && Number.isFinite(row.discountPercentage) && Array.isArray(row.services) &&
  (row.startTime == null) === (row.endTime == null);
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
