import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import adminAuthService from "../services/adminAuthService.js";
import { SESSION_EXPIRED_EVENT } from "../api/axiosClient.js";
import { clearSession, getSession, saveSession } from "../utils/session.js";
import { useToast } from "./ToastContext.jsx";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(() => getSession());
  // "checking" while a stored session is verified with the backend.
  const [status, setStatus] = useState(() => (getSession() ? "checking" : "anonymous"));
  const navigate = useNavigate();
  const toast = useToast();

  // Verify a stored token once on load (it may have expired or the account
  // may no longer be an admin).
  useEffect(() => {
    if (status !== "checking") return;
    let cancelled = false;
    adminAuthService
      .verifySession()
      .then(() => !cancelled && setStatus("authenticated"))
      .catch((error) => {
        if (cancelled) return;
        // Backend unreachable: keep the session; pages show their own errors.
        if (!error.response) {
          setStatus("authenticated");
          return;
        }
        clearSession();
        setSession(null);
        setStatus("anonymous");
      });
    return () => {
      cancelled = true;
    };
  }, [status]);

  useEffect(() => {
    const onExpired = () => {
      setSession(null);
      setStatus("anonymous");
      toast.error("Session ended", "Please sign in again.");
      navigate("/login", { replace: true });
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [navigate, toast]);

  const login = useCallback(async (email, password) => {
    const result = await adminAuthService.login(email, password);
    const next = {
      admin: result.admin,
      accessToken: result.tokens.accessToken,
      refreshToken: result.tokens.refreshToken,
    };
    saveSession(next);
    setSession(next);
    setStatus("authenticated");
    return result.admin;
  }, []);

  const logout = useCallback(async () => {
    const refreshToken = getSession()?.refreshToken;
    try {
      if (refreshToken) await adminAuthService.logout(refreshToken);
    } catch {
      // Even if the server call fails, the local session is removed.
    } finally {
      clearSession();
      setSession(null);
      setStatus("anonymous");
    }
  }, []);

  const value = useMemo(
    () => ({
      admin: session?.admin || null,
      status,
      isAuthenticated: status === "authenticated",
      login,
      logout,
    }),
    [session, status, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
};
