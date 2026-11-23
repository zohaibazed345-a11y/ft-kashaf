import { NextResponse } from 'next/server';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, appUsers, companies, drivers, driverSessions, vehicles, type UserRole } from '@/db';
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
    deviceId: z.string().trim().min(4).max(120).optional(),
    deviceInfo: z.string().trim().max(200).optional(),
  }),
  z.object({
    action: z.literal('check_driver_session'),
    sessionId: z.string().uuid(),
    deviceId: z.string().trim().min(4).max(120).optional(),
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

  // Helper to build full persistent driver session response once Admin-approved
  const buildApprovedDriverResponse = async (
    driverRecord: typeof drivers.$inferSelect,
    sessionId: string
  ) => {
    const [userRecord] = await db
      .select()
      .from(appUsers)
      .where(eq(appUsers.driverId, driverRecord.id))
      .limit(1);

    const [companyRecord] = await db
      .select()
      .from(companies)
      .where(eq(companies.id, driverRecord.companyId))
      .limit(1);

    const isOtherCompany = Boolean(
      companyRecord &&
        companyRecord.crNumber !== '7054629014' &&
        !companyRecord.nameEn.toLowerCase().includes('ft international')
    );
    const expiresAtDate = driverRecord.membershipExpiresAt ?? null;
    const daysRemaining = expiresAtDate
      ? Math.ceil((expiresAtDate.getTime() - Date.now()) / (24 * 60 * 60 * 1000))
      : null;

    if (isOtherCompany && daysRemaining !== null && daysRemaining < 0) {
      return NextResponse.json(
        {
          status: 'CLOSED',
          reason: 'MEMBERSHIP_EXPIRED',
          error: 'Membership expired (50 SAR/month). Please contact Admin to renew.',
        },
        { status: 403 }
      );
    }

    const membership = {
      isOtherCompany,
      rateSar: driverRecord.membershipRateSar ?? 50,
      expiresAt: expiresAtDate ? expiresAtDate.toISOString() : null,
      daysRemaining,
      showExpiryWarning:
        isOtherCompany &&
        daysRemaining !== null &&
        daysRemaining >= 0 &&
        daysRemaining <= 7,
    };

    const companyVehicles = await db
      .select()
      .from(vehicles)
      .where(
        and(
          eq(vehicles.companyId, driverRecord.companyId),
          eq(vehicles.status, 'ACTIVE')
        )
      );

    const assignedVehicle =
      companyVehicles.find((v) => v.id === driverRecord.assignedVehicleId) ??
      companyVehicles[0] ??
      null;

    const bundle = createSessionBundle({
      userId: userRecord?.id ?? driverRecord.id,
      companyId: driverRecord.companyId,
      driverId: driverRecord.id,
      email:
        userRecord?.email ??
        `iqama-${driverRecord.identityNumber}@ftinternational.sa`,
      role: 'DRIVER',
    });

    // Persistent 10-year expiry — only Admin Close Session terminates it
    const persistentExpiry = new Date(
      Date.now() + 10 * 365 * 24 * 60 * 60 * 1000
    ).toISOString();

    const response = NextResponse.json({
      status: 'APPROVED',
      driverSessionId: sessionId,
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
      companyProfile: companyRecord
        ? {
            id: companyRecord.id,
            nameEn: companyRecord.nameEn,
            nameAr: companyRecord.nameAr,
            crNumber: companyRecord.crNumber,
            tgaLicenseNumber: companyRecord.tgaLicenseNumber,
            logoUrl: companyRecord.logoUrl,
            officeAddress: companyRecord.officeAddress,
          }
        : null,
      membership,
      availableVehicles: companyVehicles.map((v) => ({
        id: v.id,
        plateNumberEn: v.plateNumberEn,
        plateNumberAr: v.plateNumberAr,
        vehicleModel: v.vehicleModel,
        vehicleType: v.vehicleType,
        seatCapacity: v.seatCapacity,
        operatingCardNumber: v.operatingCardNumber,
        chassisNumber: v.chassisNumber,
        sequenceNumber: v.sequenceNumber,
      })),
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
  };

  // action === 'check_driver_session' — polls Admin approval or verifies active session
  if (body.action === 'check_driver_session') {
    if (!process.env.POSTGRES_URL) {
      return NextResponse.json(
        { error: 'Database is not configured.' },
        { status: 503 }
      );
    }
    try {
      const [sess] = await db
        .select()
        .from(driverSessions)
        .where(eq(driverSessions.id, body.sessionId))
        .limit(1);

      if (!sess || sess.status === 'CLOSED' || sess.status === 'REJECTED') {
        return NextResponse.json({ status: sess?.status ?? 'CLOSED' });
      }
      // Single-device lock: if session is bound to a different deviceId, revoke immediately
      if (sess.deviceId && body.deviceId && sess.deviceId !== body.deviceId) {
        return NextResponse.json({ status: 'CLOSED' });
      }
      if (sess.status === 'PENDING') {
        return NextResponse.json({ status: 'PENDING', requestId: sess.id });
      }
      const [driverRecord] = await db
        .select()
        .from(drivers)
        .where(eq(drivers.id, sess.driverId))
        .limit(1);
      if (!driverRecord) {
        return NextResponse.json({ status: 'CLOSED' });
      }
      return await buildApprovedDriverResponse(driverRecord, sess.id);
    } catch {
      return NextResponse.json(
        { error: 'Unable to check driver session status' },
        { status: 500 }
      );
    }
  }

  // action === 'iqama_login' — requires Admin approval on first login; persistent once approved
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

      // Check if driver already has an Admin-approved active session on THIS device
      const [approvedSession] = await db
        .select()
        .from(driverSessions)
        .where(
          body.deviceId
            ? and(
                eq(driverSessions.driverId, driverRecord.id),
                eq(driverSessions.status, 'APPROVED'),
                eq(driverSessions.deviceId, body.deviceId)
              )
            : and(
                eq(driverSessions.driverId, driverRecord.id),
                eq(driverSessions.status, 'APPROVED')
              )
        )
        .orderBy(desc(driverSessions.approvedAt))
        .limit(1);

      if (approvedSession) {
        return await buildApprovedDriverResponse(driverRecord, approvedSession.id);
      }

      // Otherwise reuse existing PENDING request for this device or create a new Approval Request for Admin
      const [existingPending] = await db
        .select()
        .from(driverSessions)
        .where(
          body.deviceId
            ? and(
                eq(driverSessions.driverId, driverRecord.id),
                eq(driverSessions.status, 'PENDING'),
                eq(driverSessions.deviceId, body.deviceId)
              )
            : and(
                eq(driverSessions.driverId, driverRecord.id),
                eq(driverSessions.status, 'PENDING')
              )
        )
        .orderBy(desc(driverSessions.requestedAt))
        .limit(1);

      const pendingRow =
        existingPending ??
        (
          await db
            .insert(driverSessions)
            .values({
              driverId: driverRecord.id,
              companyId: driverRecord.companyId,
              iqamaNumber: normalizedIqama,
              status: 'PENDING',
              deviceId: body.deviceId ?? null,
              deviceInfo: body.deviceInfo ?? 'Driver App',
            })
            .returning()
        )[0];

      return NextResponse.json(
        {
          status: 'PENDING_APPROVAL',
          requestId: pendingRow?.id,
          driverNameEn: driverRecord.fullNameEn,
          driverNameAr: driverRecord.fullNameAr,
          iqamaNumber: normalizedIqama,
        },
        { status: 202 }
      );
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

      const [companyRecord] = await db
        .select()
        .from(companies)
        .where(eq(companies.id, driverRecord.companyId))
        .limit(1);

      const companyVehicles = await db
        .select()
        .from(vehicles)
        .where(
          and(
            eq(vehicles.companyId, driverRecord.companyId),
            eq(vehicles.status, 'ACTIVE')
          )
        );

      const assignedVehicle =
        companyVehicles.find((v) => v.id === driverRecord.assignedVehicleId) ??
        companyVehicles[0] ??
        null;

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
        companyProfile: companyRecord
        ? {
            id: companyRecord.id,
            nameEn: companyRecord.nameEn,
            nameAr: companyRecord.nameAr,
            crNumber: companyRecord.crNumber,
            tgaLicenseNumber: companyRecord.tgaLicenseNumber,
            logoUrl: companyRecord.logoUrl,
            officeAddress: companyRecord.officeAddress,
          }
        : null,
      availableVehicles: companyVehicles.map((v) => ({
        id: v.id,
        plateNumberEn: v.plateNumberEn,
        plateNumberAr: v.plateNumberAr,
        vehicleModel: v.vehicleModel,
        vehicleType: v.vehicleType,
        seatCapacity: v.seatCapacity,
        operatingCardNumber: v.operatingCardNumber,
        chassisNumber: v.chassisNumber,
        sequenceNumber: v.sequenceNumber,
      })),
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
