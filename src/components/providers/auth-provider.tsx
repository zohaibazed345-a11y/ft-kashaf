'use client';

import * as React from 'react';
import type { UserRole } from '@/db/schema';
import {
  clearOfflineAuthSession,
  getOrCreateDeviceId,
  isOfflineSessionActive,
  loadOfflineAuthSession,
  saveOfflineAuthSession,
  type AuthUser,
  type StoredAuthSession,
} from '@/lib/offline/auth-session';

export interface CachedDriverProfile {
  id: string;
  fullNameEn: string;
  fullNameAr: string;
  mobileNumber: string;
  identityNumber: string;
  identityType: string;
  nationality: string;
  licenseNumber: string;
  driverPin: string | null;
  driverCardNumber: string | null;
  operatingCardNumber: string | null;
  assignedVehicleId: string | null;
}

export interface CachedMembershipStatus {
  isOtherCompany: boolean;
  rateSar: number;
  expiresAt: string | null;
  daysRemaining: number | null;
  showExpiryWarning: boolean;
}

export interface CachedCompanyProfile {
  id: string;
  nameEn: string;
  nameAr: string;
  crNumber: string;
  tgaLicenseNumber: string;
  tgaLicenseCity?: string | null;
  tgaLicenseIssueDate?: string | null;
  tgaLicenseExpiryDate?: string | null;
  logoUrl: string | null;
  officeAddress: string | null;
}

export interface CachedAssignedVehicle {
  id: string;
  plateNumberEn: string;
  plateNumberAr: string;
  vehicleModel: string | null;
  modelYear?: number | null;
  vehicleColor?: string | null;
  vehicleType: string;
  seatCapacity: number;
  operatingCardNumber: string | null;
  operatingCardIssueDate?: string | null;
  operatingCardExpiryDate?: string | null;
  chassisNumber: string;
  sequenceNumber: string;
}

const DRIVER_PROFILE_STORAGE_KEY = 'ft_kashaf_driver_profile_v1';

interface LoginResult {
  ok: boolean;
  pending?: boolean;
  requestId?: string;
  driverName?: string;
  error?: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  role: UserRole | null;
  driverProfile: CachedDriverProfile | null;
  companyProfile: CachedCompanyProfile | null;
  membership: CachedMembershipStatus | null;
  assignedVehicle: CachedAssignedVehicle | null;
  availableVehicles: CachedAssignedVehicle[];
  selectVehicle: (vehicleId: string) => void;
  isAuthenticated: boolean;
  isOfflineSessionValid: boolean;
  offlineExpiresAt: string | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  pinLogin: (pin: string) => Promise<LoginResult>;
  iqamaLogin: (iqamaNumber: string) => Promise<LoginResult>;
  checkPendingApproval: (requestId: string) => Promise<LoginResult>;
  logout: () => Promise<void>;
  hasRole: (allowed: readonly UserRole[]) => boolean;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = React.useState<StoredAuthSession | null>(null);
  const [driverProfile, setDriverProfile] =
    React.useState<CachedDriverProfile | null>(null);
  const [companyProfile, setCompanyProfile] =
    React.useState<CachedCompanyProfile | null>(null);
  const [membership, setMembership] =
    React.useState<CachedMembershipStatus | null>(null);
  const [assignedVehicle, setAssignedVehicle] =
    React.useState<CachedAssignedVehicle | null>(null);
  const [availableVehicles, setAvailableVehicles] = React.useState<
    CachedAssignedVehicle[]
  >([]);
  const [isLoading, setIsLoading] = React.useState(true);

  React.useEffect(() => {
    const cached = loadOfflineAuthSession();
    setSession(cached);
    try {
      const rawProfile = window.localStorage.getItem(DRIVER_PROFILE_STORAGE_KEY);
      if (rawProfile) {
        const parsed = JSON.parse(rawProfile) as {
          driverProfile?: CachedDriverProfile | null;
          companyProfile?: CachedCompanyProfile | null;
          membership?: CachedMembershipStatus | null;
          assignedVehicle?: CachedAssignedVehicle | null;
          availableVehicles?: CachedAssignedVehicle[];
        };
        setDriverProfile(parsed.driverProfile ?? null);
        setCompanyProfile(parsed.companyProfile ?? null);
        setMembership(parsed.membership ?? null);
        setAssignedVehicle(parsed.assignedVehicle ?? null);
        setAvailableVehicles(parsed.availableVehicles ?? []);
      }
    } catch {
      // ignore corrupted storage
    }
    setIsLoading(false);

    // If an Admin-approved driver session is cached and we are online,
    // verify it has NOT been explicitly closed by Admin (never auto-logout when offline).
    if (cached?.user.role === 'DRIVER' && cached.driverSessionId) {
      void fetch('/api/v1/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'check_driver_session',
          sessionId: cached.driverSessionId,
          deviceId: getOrCreateDeviceId(),
        }),
      })
        .then(async (r) => {
          const data = (await r.json().catch(() => null)) as {
            status?: string;
            driverProfile?: CachedDriverProfile | null;
            companyProfile?: CachedCompanyProfile | null;
            membership?: CachedMembershipStatus | null;
            assignedVehicle?: CachedAssignedVehicle | null;
            availableVehicles?: CachedAssignedVehicle[];
          } | null;
          if (r.status === 403 || (data && (data.status === 'CLOSED' || data.status === 'REJECTED'))) {
            clearOfflineAuthSession();
            setSession(null);
            setDriverProfile(null);
            setCompanyProfile(null);
            setAssignedVehicle(null);
            setAvailableVehicles([]);
            setMembership(null);
            try {
              window.localStorage.removeItem(DRIVER_PROFILE_STORAGE_KEY);
            } catch {
              // ignore
            }
            return;
          }
          if (data?.status === 'APPROVED') {
            if (data.driverProfile !== undefined) setDriverProfile(data.driverProfile ?? null);
            if (data.companyProfile !== undefined) setCompanyProfile(data.companyProfile ?? null);
            if (data.membership !== undefined) setMembership(data.membership ?? null);
            if (data.availableVehicles !== undefined) setAvailableVehicles(data.availableVehicles ?? []);
            if (data.assignedVehicle !== undefined) setAssignedVehicle(data.assignedVehicle ?? null);
            try {
              window.localStorage.setItem(
                DRIVER_PROFILE_STORAGE_KEY,
                JSON.stringify({
                  driverProfile: data.driverProfile ?? null,
                  companyProfile: data.companyProfile ?? null,
                  membership: data.membership ?? null,
                  assignedVehicle: data.assignedVehicle ?? null,
                  availableVehicles: data.availableVehicles ?? [],
                })
              );
            } catch {
              // ignore
            }
          }
        })
        .catch(() => {
          // Offline: keep persistent driver session active
        });
    }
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

  const pinLogin = React.useCallback(async (pin: string): Promise<LoginResult> => {
    try {
      const res = await fetch('/api/v1/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'pin_login', pin: pin.trim() }),
      });

      const data = (await res.json()) as {
        error?: string;
        user?: AuthUser;
        accessToken?: string;
        refreshToken?: string;
        offlineExpiresAt?: string;
        driverProfile?: CachedDriverProfile | null;
        assignedVehicle?: CachedAssignedVehicle | null;
      };

      if (
        !res.ok ||
        !data.user ||
        !data.accessToken ||
        !data.refreshToken ||
        !data.offlineExpiresAt
      ) {
        return { ok: false, error: data.error ?? 'Invalid PIN' };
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
      setDriverProfile(data.driverProfile ?? null);
      setAssignedVehicle(data.assignedVehicle ?? null);
      try {
        window.localStorage.setItem(
          DRIVER_PROFILE_STORAGE_KEY,
          JSON.stringify({
            driverProfile: data.driverProfile ?? null,
            assignedVehicle: data.assignedVehicle ?? null,
          })
        );
      } catch {
        // ignore storage quota errors
      }
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: 'Network unavailable. Connect once to sign in for 7-day offline access.',
      };
    }
  }, []);

  const persistApprovedDriverSession = React.useCallback(
    (data: {
      driverSessionId?: string;
      user?: AuthUser;
      accessToken?: string;
      refreshToken?: string;
      offlineExpiresAt?: string;
      driverProfile?: CachedDriverProfile | null;
      companyProfile?: CachedCompanyProfile | null;
      membership?: CachedMembershipStatus | null;
      assignedVehicle?: CachedAssignedVehicle | null;
      availableVehicles?: CachedAssignedVehicle[];
    }): boolean => {
      if (
        !data.user ||
        !data.accessToken ||
        !data.refreshToken ||
        !data.offlineExpiresAt ||
        !data.driverSessionId
      ) {
        return false;
      }
      const stored: StoredAuthSession = {
        user: data.user,
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        offlineExpiresAt: data.offlineExpiresAt,
        savedAt: new Date().toISOString(),
        driverSessionId: data.driverSessionId,
      };
      saveOfflineAuthSession(stored);
      setSession(stored);
      setDriverProfile(data.driverProfile ?? null);
      setCompanyProfile(data.companyProfile ?? null);
      setMembership(data.membership ?? null);
      setAssignedVehicle(data.assignedVehicle ?? null);
      setAvailableVehicles(data.availableVehicles ?? []);
      try {
        window.localStorage.setItem(
          DRIVER_PROFILE_STORAGE_KEY,
          JSON.stringify({
            driverProfile: data.driverProfile ?? null,
            companyProfile: data.companyProfile ?? null,
            membership: data.membership ?? null,
            assignedVehicle: data.assignedVehicle ?? null,
            availableVehicles: data.availableVehicles ?? [],
          })
        );
      } catch {
        // ignore storage quota errors
      }
      return true;
    },
    []
  );

  const selectVehicle = React.useCallback(
    (vehicleId: string) => {
      const chosen = availableVehicles.find((v) => v.id === vehicleId);
      if (!chosen) return;
      setAssignedVehicle(chosen);
      try {
        window.localStorage.setItem(
          DRIVER_PROFILE_STORAGE_KEY,
          JSON.stringify({
            driverProfile,
            companyProfile,
            assignedVehicle: chosen,
            availableVehicles,
          })
        );
      } catch {
        // ignore
      }
    },
    [availableVehicles, driverProfile, companyProfile]
  );

  const iqamaLogin = React.useCallback(
    async (iqamaNumber: string): Promise<LoginResult> => {
      try {
        const res = await fetch('/api/v1/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'iqama_login',
            iqamaNumber: iqamaNumber.trim(),
            deviceId: getOrCreateDeviceId(),
            deviceInfo:
              typeof navigator !== 'undefined'
                ? navigator.userAgent.slice(0, 120)
                : 'Driver App',
          }),
        });

        const data = (await res.json()) as {
          status?: string;
          requestId?: string;
          driverNameEn?: string;
          driverNameAr?: string;
          driverSessionId?: string;
          error?: string;
          user?: AuthUser;
          accessToken?: string;
          refreshToken?: string;
          offlineExpiresAt?: string;
          driverProfile?: CachedDriverProfile | null;
          assignedVehicle?: CachedAssignedVehicle | null;
        };

        if (data.status === 'PENDING_APPROVAL' && data.requestId) {
          return {
            ok: false,
            pending: true,
            requestId: data.requestId,
            driverName: data.driverNameEn || data.driverNameAr || iqamaNumber,
          };
        }

        if (!res.ok || !persistApprovedDriverSession(data)) {
          return { ok: false, error: data.error ?? 'Iqama number not found' };
        }

        return { ok: true };
      } catch {
        return {
          ok: false,
          error: 'Network unavailable. Connect once to sign in with your Iqama number.',
        };
      }
    },
    [persistApprovedDriverSession]
  );

  const checkPendingApproval = React.useCallback(
    async (requestId: string): Promise<LoginResult> => {
      try {
        const res = await fetch('/api/v1/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'check_driver_session',
            sessionId: requestId,
            deviceId: getOrCreateDeviceId(),
          }),
        });
        const data = (await res.json()) as {
          status?: string;
          driverSessionId?: string;
          error?: string;
          user?: AuthUser;
          accessToken?: string;
          refreshToken?: string;
          offlineExpiresAt?: string;
          driverProfile?: CachedDriverProfile | null;
          assignedVehicle?: CachedAssignedVehicle | null;
        };
        if (data.status === 'APPROVED' && persistApprovedDriverSession(data)) {
          return { ok: true };
        }
        if (data.status === 'PENDING') {
          return { ok: false, pending: true, requestId };
        }
        return {
          ok: false,
          error:
            data.status === 'REJECTED'
              ? 'Approval request was rejected by Admin'
              : 'Session closed by Admin',
        };
      } catch {
        return { ok: false, pending: true, requestId };
      }
    },
    [persistApprovedDriverSession]
  );

  const logout = React.useCallback(async () => {
    clearOfflineAuthSession();
    setSession(null);
    setDriverProfile(null);
    setCompanyProfile(null);
    setAssignedVehicle(null);
    setAvailableVehicles([]);
    setMembership(null);
    try {
      window.localStorage.removeItem(DRIVER_PROFILE_STORAGE_KEY);
    } catch {
      // ignore
    }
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
      driverProfile,
      companyProfile,
      membership,
      assignedVehicle,
      availableVehicles,
      selectVehicle,
      isAuthenticated: user !== null,
      isOfflineSessionValid,
      offlineExpiresAt: session?.offlineExpiresAt ?? null,
      isLoading,
      login,
      pinLogin,
      iqamaLogin,
      checkPendingApproval,
      logout,
      hasRole,
    }),
    [
      user,
      role,
      driverProfile,
      companyProfile,
      membership,
      assignedVehicle,
      availableVehicles,
      selectVehicle,
      isOfflineSessionValid,
      session,
      isLoading,
      login,
      pinLogin,
      iqamaLogin,
      checkPendingApproval,
      logout,
      hasRole,
    ]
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
