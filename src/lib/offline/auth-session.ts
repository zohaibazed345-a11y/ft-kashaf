import type { UserRole } from '@/db/schema';

export const AUTH_STORAGE_KEY = 'ft_kashaf_auth_session_v2';
const LEGACY_AUTH_STORAGE_KEY = 'ft_kashaf_auth_session';
export const OFFLINE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface AuthUser {
  userId: string;
  companyId: string;
  driverId: string | null;
  email: string;
  role: UserRole;
}

export interface StoredAuthSession {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
  offlineExpiresAt: string;
  savedAt: string;
  driverSessionId?: string | null;
}

export function isOfflineSessionActive(
  session: StoredAuthSession | null
): boolean {
  if (!session) return false;
  // Admin-approved driver sessions persist indefinitely until Admin explicitly closes them
  if (session.user.role === 'DRIVER') {
    return Boolean(session.driverSessionId);
  }
  const expiresMs = Date.parse(session.offlineExpiresAt);
  if (Number.isNaN(expiresMs)) return false;
  return Date.now() < expiresMs;
}

export function loadOfflineAuthSession(): StoredAuthSession | null {
  if (typeof window === 'undefined') return null;
  try {
    // Clear legacy pre-approval driver sessions immediately
    if (window.localStorage.getItem(LEGACY_AUTH_STORAGE_KEY)) {
      window.localStorage.removeItem(LEGACY_AUTH_STORAGE_KEY);
    }
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredAuthSession;
    if (!isOfflineSessionActive(parsed)) {
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveOfflineAuthSession(session: StoredAuthSession): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore quota/storage errors
  }
}

export function clearOfflineAuthSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
