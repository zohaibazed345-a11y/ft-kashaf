import type { UserRole } from '@/db/schema';
import type { SessionTokenPayload } from './session';

export class AuthError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 403) {
    super(message);
    this.name = 'AuthError';
    this.statusCode = statusCode;
  }
}

export function assertRole(
  session: SessionTokenPayload | null,
  allowedRoles: readonly UserRole[]
): SessionTokenPayload {
  if (!session) {
    throw new AuthError('Authentication required', 401);
  }
  if (!allowedRoles.includes(session.role)) {
    throw new AuthError(
      `Forbidden: role '${session.role}' does not have access to this resource`,
      403
    );
  }
  return session;
}

export function canAccessDriverResource(
  session: SessionTokenPayload | null,
  targetDriverId: string
): boolean {
  if (!session) return false;
  if (session.role === 'ADMIN') return true;
  if (session.role === 'DRIVER') {
    return session.driverId !== null && session.driverId === targetDriverId;
  }
  return false;
}
