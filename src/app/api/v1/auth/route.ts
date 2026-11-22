import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, appUsers, drivers, vehicles, type UserRole } from '@/db';
import {
  OFFLINE_SESSION_TTL_SECONDS,
  createSessionBundle,
  verifyPassword,
  verifySessionToken,
} from '@/lib/auth/session';

const SESSION_COOKIE_NAME = 'ft_kashaf_session';

const authRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('login'),
    email: z.string().email(),
    password: z.string().min(6),
  }),
  z.object({
    action: z.literal('pin_login'),
    pin: z.string().trim().min(1).max(20),
    mobileNumber: z.string().trim().optional(),
  }),
  z.object({
    action: z.literal('iqama_login'),
    iqamaNumber: z.string().trim().min(6).max(20),
  }),
  z.object({
    action: z.literal('refresh'),
    refreshToken: z.string().min(10).optional(),
  }),
  z.object({
    action: z.literal('logout'),
  }),
  z.object({
    action: z.literal('session'),
    token: z.string().min(10).optional(),
  }),
]);

function extractCookieToken(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;
  const match = cookieHeader
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (!match) return null;
  return decodeURIComponent(match.slice(SESSION_COOKIE_NAME.length + 1));
}

export async function GET(request: Request) {
  const token = extractCookieToken(request);
  const payload = token ? verifySessionToken(token) : null;
  return NextResponse.json({
    authenticated: payload !== null,
    user: payload
      ? {
          userId: payload.userId,
          companyId: payload.companyId,
          driverId: payload.driverId,
          email: payload.email,
          role: payload.role,
        }
      : null,
  });
}

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = authRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const body = parsed.data;

  if (body.action === 'logout') {
    const response = NextResponse.json({ success: true });
    response.cookies.set(SESSION_COOKIE_NAME, '', {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 0,
    });
    return response;
  }

  if (body.action === 'session') {
    const token = body.token ?? extractCookieToken(request);
    const payload = token ? verifySessionToken(token) : null;
    if (!payload) {
      return NextResponse.json({ authenticated: false, user: null }, { status: 401 });
    }
    return NextResponse.json({
      authenticated: true,
      user: {
        userId: payload.userId,
        companyId: payload.companyId,
        driverId: payload.driverId,
        email: payload.email,
        role: payload.role,
      },
      exp: payload.exp,
    });
  }

  if (body.action === 'refresh') {
    const token = body.refreshToken ?? extractCookieToken(request);
    const payload = token ? verifySessionToken(token) : null;
    if (!payload || payload.tokenType !== 'refresh') {
      return NextResponse.json(
        { error: 'Invalid or expired refresh token' },
        { status: 401 }
      );
    }

    const bundle = createSessionBundle({
      userId: payload.userId,
      companyId: payload.companyId,
      driverId: payload.driverId,
      email: payload.email,
      role: payload.role,
    });

    const response = NextResponse.json(bundle);
    response.cookies.set(SESSION_COOKIE_NAME, bundle.refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: OFFLINE_SESSION_TTL_SECONDS,
    });
    return response;
  }

  // action === 'iqama_login' — persistent driver Iqama sign-in (365-day session)
  if (body.action === 'iqama_login') {
    if (!process.env.POSTGRES_URL) {
      return NextResponse.json(
        { error: 'Database is not configured for authentication.' },
        { status: 503 }
      );
    }

    try {
      const normalizedIqama = body.iqamaNumber.trim();
      const [driverRecord] = await db
        .select()
        .from(drivers)
        .where(eq(drivers.identityNumber, normalizedIqama))
        .limit(1);

      if (!driverRecord) {
        return NextResponse.json(
          { error: 'Iqama number not found in fleet registry' },
          { status: 401 }
        );
      }

      const [userRecord] = await db
        .select()
        .from(appUsers)
        .where(eq(appUsers.driverId, driverRecord.id))
        .limit(1);

      const [assignedVehicle] = driverRecord.assignedVehicleId
        ? await db
            .select()
            .from(vehicles)
            .where(eq(vehicles.id, driverRecord.assignedVehicleId))
            .limit(1)
        : [];

      const bundle = createSessionBundle({
        userId: userRecord?.id ?? driverRecord.id,
        companyId: driverRecord.companyId,
        driverId: driverRecord.id,
        email:
          userRecord?.email ?? `iqama-${normalizedIqama}@ftinternational.sa`,
        role: 'DRIVER',
      });

      // Extend offline expiry to 365 days so drivers stay persistently logged in
      const persistentExpiry = new Date(
        Date.now() + 365 * 24 * 60 * 60 * 1000
      ).toISOString();

      const response = NextResponse.json({
        ...bundle,
        offlineExpiresAt: persistentExpiry,
        driverProfile: {
          id: driverRecord.id,
          fullNameEn: driverRecord.fullNameEn,
          fullNameAr: driverRecord.fullNameAr,
          mobileNumber: driverRecord.mobileNumber,
          identityNumber: driverRecord.identityNumber,
          identityType: driverRecord.identityType,
          nationality: driverRecord.nationality,
          licenseNumber: driverRecord.licenseNumber,
          driverPin: driverRecord.driverPin,
          driverCardNumber: driverRecord.driverCardNumber,
          operatingCardNumber:
            driverRecord.operatingCardNumber ??
            assignedVehicle?.operatingCardNumber ??
            null,
          assignedVehicleId: driverRecord.assignedVehicleId,
        },
        assignedVehicle: assignedVehicle
          ? {
              id: assignedVehicle.id,
              plateNumberEn: assignedVehicle.plateNumberEn,
              plateNumberAr: assignedVehicle.plateNumberAr,
              vehicleModel: assignedVehicle.vehicleModel,
              vehicleType: assignedVehicle.vehicleType,
              seatCapacity: assignedVehicle.seatCapacity,
              operatingCardNumber: assignedVehicle.operatingCardNumber,
              chassisNumber: assignedVehicle.chassisNumber,
              sequenceNumber: assignedVehicle.sequenceNumber,
            }
          : null,
      });

      response.cookies.set(SESSION_COOKIE_NAME, bundle.refreshToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 365 * 24 * 60 * 60,
      });
      return response;
    } catch {
      return NextResponse.json(
        { error: 'Driver Iqama authentication unavailable' },
        { status: 500 }
      );
    }
  }

  // action === 'pin_login' — quick driver numeric PIN sign-in
  if (body.action === 'pin_login') {
    if (!process.env.POSTGRES_URL) {
      return NextResponse.json(
        { error: 'Database is not configured for authentication.' },
        { status: 503 }
      );
    }

    try {
      const normalizedPin = body.pin.trim();
      const normalizedMobile = body.mobileNumber?.trim();

      const [driverRecord] = await db
        .select()
        .from(drivers)
        .where(
          normalizedMobile
            ? and(
                eq(drivers.driverPin, normalizedPin),
                eq(drivers.mobileNumber, normalizedMobile)
              )
            : eq(drivers.driverPin, normalizedPin)
        )
        .limit(1);

      if (!driverRecord) {
        return NextResponse.json(
          { error: 'Invalid driver PIN' },
          { status: 401 }
        );
      }

      const [userRecord] = await db
        .select()
        .from(appUsers)
        .where(eq(appUsers.driverId, driverRecord.id))
        .limit(1);

      const [assignedVehicle] = driverRecord.assignedVehicleId
        ? await db
            .select()
            .from(vehicles)
            .where(eq(vehicles.id, driverRecord.assignedVehicleId))
            .limit(1)
        : [];

      const bundle = createSessionBundle({
        userId: userRecord?.id ?? driverRecord.id,
        companyId: driverRecord.companyId,
        driverId: driverRecord.id,
        email:
          userRecord?.email ?? `driver${normalizedPin}@ftinternational.sa`,
        role: 'DRIVER',
      });

      const response = NextResponse.json({
        ...bundle,
        driverProfile: {
          id: driverRecord.id,
          fullNameEn: driverRecord.fullNameEn,
          fullNameAr: driverRecord.fullNameAr,
          mobileNumber: driverRecord.mobileNumber,
          identityNumber: driverRecord.identityNumber,
          identityType: driverRecord.identityType,
          nationality: driverRecord.nationality,
          licenseNumber: driverRecord.licenseNumber,
          driverPin: driverRecord.driverPin,
          driverCardNumber: driverRecord.driverCardNumber,
          operatingCardNumber:
            driverRecord.operatingCardNumber ??
            assignedVehicle?.operatingCardNumber ??
            null,
          assignedVehicleId: driverRecord.assignedVehicleId,
        },
        assignedVehicle: assignedVehicle
          ? {
              id: assignedVehicle.id,
              plateNumberEn: assignedVehicle.plateNumberEn,
              plateNumberAr: assignedVehicle.plateNumberAr,
              vehicleModel: assignedVehicle.vehicleModel,
              vehicleType: assignedVehicle.vehicleType,
              seatCapacity: assignedVehicle.seatCapacity,
              operatingCardNumber: assignedVehicle.operatingCardNumber,
              chassisNumber: assignedVehicle.chassisNumber,
              sequenceNumber: assignedVehicle.sequenceNumber,
            }
          : null,
      });

      response.cookies.set(SESSION_COOKIE_NAME, bundle.refreshToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: OFFLINE_SESSION_TTL_SECONDS,
      });
      return response;
    } catch {
      return NextResponse.json(
        { error: 'Driver PIN authentication unavailable' },
        { status: 500 }
      );
    }
  }

  // action === 'login' — strictly authenticated against live Vercel Postgres
  if (!process.env.POSTGRES_URL) {
    return NextResponse.json(
      { error: 'Database is not configured for authentication.' },
      { status: 503 }
    );
  }

  const normalizedEmail = body.email.trim().toLowerCase();

  try {
    const [record] = await db
      .select()
      .from(appUsers)
      .where(eq(appUsers.email, normalizedEmail))
      .limit(1);

    if (
      !record ||
      !record.isActive ||
      !verifyPassword(body.password, record.passwordHash)
    ) {
      return NextResponse.json(
        { error: 'Invalid email or password' },
        { status: 401 }
      );
    }

    const bundle = createSessionBundle({
      userId: record.id,
      companyId: record.companyId,
      driverId: record.driverId,
      email: record.email,
      role: record.role as UserRole,
    });

    const response = NextResponse.json(bundle);
    response.cookies.set(SESSION_COOKIE_NAME, bundle.refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: OFFLINE_SESSION_TTL_SECONDS,
    });
    return response;
  } catch {
    return NextResponse.json(
      { error: 'Authentication service unavailable' },
      { status: 500 }
    );
  }
}
