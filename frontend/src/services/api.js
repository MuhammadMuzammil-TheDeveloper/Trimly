
import axios from 'axios';
import { API_CONFIG } from '../constants/config';
import { noteServerDate } from '../utils/serverClock';

const api = axios.create({
  baseURL: API_CONFIG.BASE_URL,
  timeout: API_CONFIG.TIMEOUT,
  headers: {
    'Content-Type': 'application/json',
  },
});

// These handlers will be registered by useAuthStore.
let refreshHandler = null;
let refreshFailureHandler = null;

// Shared promise prevents multiple simultaneous refresh requests.
let refreshPromise = null;

export const setAuthRefreshHandlers = ({ refresh, onFailure }) => {
  refreshHandler = refresh;
  refreshFailureHandler = onFailure;
};

api.interceptors.response.use(
  (response) => {
    noteServerDate(response.headers?.date);
    return response;
  },

  async (error) => {
    const originalRequest = error.config;

    if (error.response?.status !== 401 || !originalRequest) {
      return Promise.reject(error);
    }

    const url = originalRequest.url || '';

    // Do not attempt to refresh these authentication requests.
    if (
      url.includes('/auth/login') ||
      url.includes('/auth/refresh-token') ||
      url.includes('/auth/logout') ||
      // Do not recursively refresh/logout during device cleanup.
      url.includes('/notifications/push-token')
    ) {
      return Promise.reject(error);
    }

    // Prevent retry loops.
    if (originalRequest._retry) {
      return Promise.reject(error);
    }

    if (!refreshHandler) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    try {
      if (!refreshPromise) {
        refreshPromise = (async () => {
          try {
            return await refreshHandler();
          } catch (refreshError) {
            if (refreshFailureHandler) {
              await refreshFailureHandler();
            }

            throw refreshError;
          } finally {
            refreshPromise = null;
          }
        })();
      }

      const newAccessToken = await refreshPromise;

      originalRequest.headers = originalRequest.headers || {};
      originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;

      // Retry the original request.
      return api(originalRequest);
    } catch (refreshError) {
      return Promise.reject(refreshError);
    }
  }
);

export default api;
