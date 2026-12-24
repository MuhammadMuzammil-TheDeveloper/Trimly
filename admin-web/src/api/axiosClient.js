import axios from "axios";
import { clearSession, getAccessToken, getSession, saveSession } from "../utils/session.js";

export const SESSION_EXPIRED_EVENT = "trimly-admin:session-expired";

// Empty base URL = same origin; Vite proxies /api to the backend.
const axiosClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "",
  timeout: 20000,
  headers: { "Content-Type": "application/json" },
});

axiosClient.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// When the access token expires, ask the backend for a new one with the stored refresh token
// and repeat the request once. All requests that fail at the same time share one refresh.
let refreshing = null;
const refreshAccessToken = () => {
  const session = getSession();
  if (!session?.refreshToken) return Promise.reject(new Error("NO_REFRESH_TOKEN"));
  if (!refreshing) {
    // A bare axios call: the interceptors above must not run for the refresh itself.
    refreshing = axios
      .post(`${axiosClient.defaults.baseURL}/auth/refresh-token`, { refreshToken: session.refreshToken }, { timeout: 20000 })
      .then(({ data }) => {
        const tokens = data.data;
        saveSession({ ...getSession(), accessToken: tokens.accessToken, refreshToken: tokens.refreshToken || session.refreshToken });
        return tokens.accessToken;
      })
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
};

axiosClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error.response?.status;
    const url = error.config?.url || "";
    const isAuthCall = url.includes("/api/admin/login") || url.includes("/api/admin/logout");

    if (status === 401 && !isAuthCall && error.config && !error.config._retried && getSession()?.refreshToken) {
      try {
        const accessToken = await refreshAccessToken();
        error.config._retried = true;
        error.config.headers.Authorization = `Bearer ${accessToken}`;
        return await axiosClient(error.config);
      } catch (retryError) {
        // A normal failure (e.g. 409) or a network problem is shown as it is; the session stays.
        if (!retryError.response || retryError.response.status !== 401) return Promise.reject(retryError);
        // Otherwise the refresh token is no longer valid: fall through and end the session.
      }
    }

    const code = error.response?.data?.error?.code;
    const lostAccess = status === 403 && ["USER_NOT_FOUND", "ACCESS_DENIED"].includes(code);

    // Expired/invalid token or the account lost ADMIN access: end the session.
    if (!isAuthCall && (status === 401 || lostAccess)) {
      clearSession();
      window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
    }

    return Promise.reject(error);
  },
);

export default axiosClient;
