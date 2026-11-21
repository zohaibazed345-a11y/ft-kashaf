'use client';

import * as React from 'react';
import type { UserRole } from '@/db/schema';
import {
  clearOfflineAuthSession,
  isOfflineSessionActive,
  loadOfflineAuthSession,
  saveOfflineAuthSession,
  type AuthUser,
  type StoredAuthSession,
} from '@/lib/offline/auth-session';

interface LoginResult {
  ok: boolean;
  error?: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  role: UserRole | null;
  isAuthenticated: boolean;
  isOfflineSessionValid: boolean;
  offlineExpiresAt: string | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  logout: () => Promise<void>;
  hasRole: (allowed: readonly UserRole[]) => boolean;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = React.useState<StoredAuthSession | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);

  React.useEffect(() => {
    const cached = loadOfflineAuthSession();
    setSession(cached);
    setIsLoading(false);
  }, []);

  const login = React.useCallback(
    async (email: string, password: string): Promise<LoginResult> => {
      try {
        const res = await fetch('/api/v1/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'login', email, password }),
        });

        const data = (await res.json()) as {
          error?: string;
          user?: AuthUser;
          accessToken?: string;
          refreshToken?: string;
          offlineExpiresAt?: string;
        };

        if (
          !res.ok ||
          !data.user ||
          !data.accessToken ||
          !data.refreshToken ||
          !data.offlineExpiresAt
        ) {
          return { ok: false, error: data.error ?? 'Authentication failed' };
        }

        const stored: StoredAuthSession = {
          user: data.user,
          accessToken: data.accessToken,
          refreshToken: data.refreshToken,
          offlineExpiresAt: data.offlineExpiresAt,
          savedAt: new Date().toISOString(),
        };

        saveOfflineAuthSession(stored);
        setSession(stored);
        return { ok: true };
      } catch {
        return {
          ok: false,
          error: 'Network unavailable. Connect once to sign in for 7-day offline access.',
        };
      }
    },
    []
  );

  const logout = React.useCallback(async () => {
    clearOfflineAuthSession();
    setSession(null);
    try {
      await fetch('/api/v1/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' }),
      });
    } catch {
      // Offline logout still clears local session cleanly
    }
  }, []);

  const isOfflineSessionValid = isOfflineSessionActive(session);
  const user = isOfflineSessionValid ? session?.user ?? null : null;
  const role = user?.role ?? null;

  const hasRole = React.useCallback(
    (allowed: readonly UserRole[]) => {
      if (!role) return false;
      return allowed.includes(role);
    },
    [role]
  );

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      role,
      isAuthenticated: user !== null,
      isOfflineSessionValid,
      offlineExpiresAt: session?.offlineExpiresAt ?? null,
      isLoading,
      login,
      logout,
      hasRole,
    }),
    [user, role, isOfflineSessionValid, session, isLoading, login, logout, hasRole]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
