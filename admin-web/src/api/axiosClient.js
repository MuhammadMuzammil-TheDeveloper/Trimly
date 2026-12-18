import axios from "axios";
import { clearSession, getAccessToken } from "../utils/session.js";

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

axiosClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const url = error.config?.url || "";
    const isAuthCall = url.includes("/api/admin/login") || url.includes("/api/admin/logout");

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
