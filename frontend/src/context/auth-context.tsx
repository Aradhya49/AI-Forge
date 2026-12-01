"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, ApiError, tokenStorage, UNAUTHORIZED_EVENT } from "@/lib/api-client";
import type { AuthStatus, LoginInput, RegisterInput, User } from "@/types";

interface AuthContextValue {
  user: User | null;
  status: AuthStatus;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Holds the signed-in user. There is no client-side credential checking:
 * every sign-in goes through the backend (api.auth.*) and the JWT it returns.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");

  // Restore the session from a stored token by asking the backend who we are.
  useEffect(() => {
    let cancelled = false;
    if (!tokenStorage.get()) {
      setStatus("unauthenticated");
      return;
    }
    api.auth
      .me()
      .then((me) => {
        if (cancelled) return;
        setUser(me);
        setStatus("authenticated");
      })
      .catch((error) => {
        if (error instanceof ApiError && error.status === 401) tokenStorage.clear();
        if (cancelled) return;
        setUser(null);
        setStatus("unauthenticated");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const logout = useCallback(() => {
    tokenStorage.clear();
    setUser(null);
    setStatus("unauthenticated");
  }, []);

  // Any 401 from an authenticated request ends the session.
  useEffect(() => {
    window.addEventListener(UNAUTHORIZED_EVENT, logout);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, logout);
  }, [logout]);

  const login = useCallback(async (input: LoginInput) => {
    const result = await api.auth.login(input);
    tokenStorage.set(result.token);
    setUser(result.user);
    setStatus("authenticated");
  }, []);

  const register = useCallback(async (input: RegisterInput) => {
    const result = await api.auth.register(input);
    tokenStorage.set(result.token);
    setUser(result.user);
    setStatus("authenticated");
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    await api.auth.forgotPassword(email);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, status, login, register, requestPasswordReset, logout }),
    [user, status, login, register, requestPasswordReset, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within <AuthProvider>");
  return context;
}
