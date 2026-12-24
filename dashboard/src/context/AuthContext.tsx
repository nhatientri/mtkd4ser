import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import * as api from "../lib/api";
import type { UserOut } from "../types/api";

interface AuthContextValue {
  user: UserOut | null;
  token: string | null;
  loading: boolean;
  /** QA or admin: may review sessions, acknowledge alerts, and see every agent's data. */
  isSupervisor: boolean;
  /** Shown on the login page: why the user was signed out without asking, or that a sign-out could not
   * reach the server. Otherwise null. */
  signOutReason: string | null;
  /** True when a stored sign-in could not be checked because the server is unreachable. */
  serverUnreachable: boolean;
  /** Check the stored sign-in again (after `serverUnreachable`). */
  retryVerify: () => void;
  login: (email: string, password: string) => Promise<void>;
  logout: (reason?: string) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => api.getStoredToken());
  const [user, setUser] = useState<UserOut | null>(null);
  const [loading, setLoading] = useState<boolean>(() => Boolean(api.getStoredToken()));
  const [signOutReason, setSignOutReason] = useState<string | null>(null);
  const [serverUnreachable, setServerUnreachable] = useState(false);
  const [verifyAttempt, setVerifyAttempt] = useState(0);
  const retryVerify = useCallback(() => setVerifyAttempt((n) => n + 1), []);

  const logout = useCallback((reason?: string) => {
    // Signing out on purpose also revokes the token server-side, so a copy of it stops working.
    // Best effort: the local sign-out happens even if the server cannot be reached.
    if (!reason && api.getStoredToken()) {
      void api.logout().catch((err) => {
        const revoked = err instanceof api.ApiError && err.status === 401; // the token was already dead
        if (!revoked && !api.getStoredToken()) {
          setSignOutReason("Signed out here. The server could not be reached, so other devices and the Chrome extension may still be signed in.");
        }
      });
    }
    api.clearStoredToken();
    setToken(null);
    setUser(null);
    setServerUnreachable(false);
    setSignOutReason(reason ?? null);
  }, []);

  // Any API call answered 401 means the token expired or was revoked (role change, deactivation).
  useEffect(() => {
    const onExpired = () => logout("You were signed out (your sign-in expired, you signed out in another app such as the Chrome extension, or an administrator changed your account). Please sign in again.");
    window.addEventListener(api.SESSION_EXPIRED_EVENT, onExpired);
    // Signing in or out in another tab changes the stored token ("storage" fires only in other tabs):
    // reload so this tab shows the account the token now belongs to, never the previous one.
    const onStorage = (event: StorageEvent) => {
      if (event.key === api.TOKEN_STORAGE_KEY) window.location.reload();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(api.SESSION_EXPIRED_EVENT, onExpired);
      window.removeEventListener("storage", onStorage);
    };
  }, [logout]);

  useEffect(() => {
    let cancelled = false;
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setServerUnreachable(false);
    api
      .getMe()
      .then((me) => {
        if (!cancelled) setUser(me);
      })
      .catch(() => {
        // A 401 has already signed us out (api.SESSION_EXPIRED_EVENT removed the token). Anything else
        // (the server restarting, a network blip) keeps the sign-in and offers a retry.
        if (!cancelled && api.getStoredToken()) setServerUnreachable(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, verifyAttempt]);

  const login = useCallback(async (email: string, password: string): Promise<void> => {
    const resp = await api.login(email, password);
    api.setStoredToken(resp.access_token);
    setToken(resp.access_token);
    setUser(resp.user);
    setSignOutReason(null);
  }, []);

  const isSupervisor = user?.role === "qa" || user?.role === "admin";

  return (
    <AuthContext.Provider value={{ user, token, loading, isSupervisor, signOutReason, serverUnreachable, retryVerify, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
