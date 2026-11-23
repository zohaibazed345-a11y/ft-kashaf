import {
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import type { UserRole } from '@/db/schema';

export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60; // 1 hour
export const OFFLINE_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

export interface SessionTokenPayload {
  userId: string;
  companyId: string;
  driverId: string | null;
  identityNumber?: string | null;
  email: string;
  role: UserRole;
  tokenType: 'access' | 'refresh';
  iat: number;
  exp: number;
}

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.length >= 16) {
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET environment variable must be set in production.');
  }
  return 'ft-kashaf-dev-only-jwt-secret-change-in-production';
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derivedKey = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derivedKey}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;

  const expectedBuffer = Buffer.from(keyHex, 'hex');
  const derivedBuffer = scryptSync(password, salt, 64);

  if (expectedBuffer.length !== derivedBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, derivedBuffer);
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function signSessionToken(
  claims: Omit<SessionTokenPayload, 'iat' | 'exp'>,
  ttlSeconds: number
): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionTokenPayload = {
    ...claims,
    iat: now,
    exp: now + ttlSeconds,
  };

  const headerEncoded = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadEncoded = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${headerEncoded}.${payloadEncoded}`;

  const signature = createHmac('sha256', getJwtSecret())
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signature}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerEncoded, payloadEncoded, signatureProvided] = parts;
    if (!headerEncoded || !payloadEncoded || !signatureProvided) return null;

    const signingInput = `${headerEncoded}.${payloadEncoded}`;
    const expectedSignature = createHmac('sha256', getJwtSecret())
      .update(signingInput)
      .digest('base64url');

    const providedBuf = Buffer.from(signatureProvided, 'utf8');
    const expectedBuf = Buffer.from(expectedSignature, 'utf8');
    if (providedBuf.length !== expectedBuf.length) return null;
    if (!timingSafeEqual(providedBuf, expectedBuf)) return null;

    const payload = JSON.parse(base64UrlDecode(payloadEncoded)) as SessionTokenPayload;
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= now) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export function createSessionBundle(user: {
  userId: string;
  companyId: string;
  driverId: string | null;
  identityNumber?: string | null;
  email: string;
  role: UserRole;
}) {
  const accessToken = signSessionToken(
    { ...user, tokenType: 'access' },
    ACCESS_TOKEN_TTL_SECONDS
  );
  const refreshToken = signSessionToken(
    { ...user, tokenType: 'refresh' },
    OFFLINE_SESSION_TTL_SECONDS
  );
  const offlineExpiresAt = new Date(
    Date.now() + OFFLINE_SESSION_TTL_SECONDS * 1000
  ).toISOString();

  return {
    user,
    accessToken,
    refreshToken,
    offlineExpiresAt,
  };
}

export function getSessionFromRequest(
  request: Request
): SessionTokenPayload | null {
  const authHeader = request.headers.get('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    const verified = verifySessionToken(bearer);
    if (verified) return verified;
  }

  const cookieHeader = request.headers.get('cookie');
  if (cookieHeader) {
    const match = cookieHeader
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('ft_kashaf_session='));
    if (match) {
      const token = decodeURIComponent(match.slice('ft_kashaf_session='.length));
      const verified = verifySessionToken(token);
      if (verified) return verified;
    }
  }

  return null;
}
