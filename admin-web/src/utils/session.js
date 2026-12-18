// The admin session is kept in sessionStorage: it is scoped to the browser
// tab and cleared when the tab closes. The backend uses bearer JWTs (no
// cookies), so the token must be readable by the app to send it.
const STORAGE_KEY = "trimly_admin_session";

export const getSession = () => {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const saveSession = (session) => {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Storage unavailable (private mode etc.) - session lives in memory only.
  }
};

export const clearSession = () => {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
};

export const getAccessToken = () => getSession()?.accessToken || null;
