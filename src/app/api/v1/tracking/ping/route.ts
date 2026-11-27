import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, drivers, driverLocations, driverSessions } from '@/db';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole, canAccessDriverResource } from '@/lib/auth/rbac';

const trackingPingSchema = z.object({
  idempotencyKey: z.string().uuid().optional(),
  driverId: z.string().uuid(),
  driverSessionId: z.string().uuid().optional(),
  deviceId: z.string().max(120).optional(),
  vehicleId: z.string().uuid().optional(),
  manifestId: z.string().uuid().optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  speedKmh: z.number().min(0).max(300).optional(),
  heading: z.number().min(0).max(360).optional(),
  accuracy: z.number().min(0).optional(),
  gpsEnabled: z.boolean().default(true),
  gpsErrorReason: z.enum(['LOCATION_OFF', 'PERMISSION_REVOKED']).optional(),
  recordedAt: z.union([z.number().int().positive(), z.string()]).optional(),
  sourceMode: z.enum(['REALTIME', 'OFFLINE_SYNC']).default('REALTIME'),
});

export async function POST(request: Request) {
  try {
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    const parsed = trackingPingSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const ping = parsed.data;
    const rawJwtSession = getSessionFromRequest(request);

    // Authenticate via JWT session OR active Admin-approved driverSessionId (for long multi-hour trips)
    if (rawJwtSession) {
      const session = assertRole(rawJwtSession, ['ADMIN', 'DRIVER']);
      if (!canAccessDriverResource(session, ping.driverId)) {
        return NextResponse.json(
          { error: 'Forbidden: cannot submit telemetry for another driver' },
          { status: 403 }
        );
      }
    } else if (!ping.driverSessionId) {
      return NextResponse.json(
        { error: 'Authentication required for tracking ping' },
        { status: 401 }
      );
    }

    // Verify active Admin-approved driver session and enforce single-device lock
    if (ping.driverSessionId) {
      const [sess] = await db
        .select()
        .from(driverSessions)
        .where(
          and(
            eq(driverSessions.id, ping.driverSessionId),
            eq(driverSessions.driverId, ping.driverId)
          )
        )
        .limit(1);

      if (
        !sess ||
        sess.status !== 'APPROVED' ||
        (sess.deviceId && ping.deviceId && sess.deviceId !== ping.deviceId)
      ) {
        return NextResponse.json(
          { ok: false, sessionStatus: 'CLOSED' },
          { status: 401 }
        );
      }
    }

    const recordedDate =
      ping.recordedAt !== undefined ? new Date(ping.recordedAt) : new Date();

    // Instant Location-Off / Permission-Revoked alert — preserve last known coordinates
    if (!ping.gpsEnabled) {
      const [existing] = await db
        .select({ locationOffSince: drivers.locationOffSince })
        .from(drivers)
        .where(eq(drivers.id, ping.driverId))
        .limit(1);
      const offSince = existing?.locationOffSince ?? recordedDate;
      const gpsState =
        ping.gpsErrorReason === 'PERMISSION_REVOKED' ? 'PERMISSION_DENIED' : 'OFF';

      await db
        .update(drivers)
        .set({
          lastSeenAt: recordedDate,
          gpsState,
          locationOffSince: offSince,
          trackingStatus: 'LOCATION_OFF',
        })
        .where(eq(drivers.id, ping.driverId));

      return NextResponse.json({
        ok: true,
        sessionStatus: 'ACTIVE',
        driverId: ping.driverId,
        trackingStatus: 'LOCATION_OFF',
        gpsState,
        locationOffSince: offSince.toISOString(),
        gpsErrorReason: ping.gpsErrorReason ?? 'LOCATION_OFF',
        recordedAt: recordedDate.toISOString(),
      });
    }

    if (ping.latitude === undefined || ping.longitude === undefined) {
      return NextResponse.json(
        { error: 'latitude and longitude are required when gpsEnabled is true' },
        { status: 400 }
      );
    }

    const speed = ping.speedKmh ?? 0;
    const trackingStatus = speed > 3 ? 'MOVING' : 'IDLE';

    await db
      .insert(driverLocations)
      .values({
        ...(ping.idempotencyKey ? { id: ping.idempotencyKey } : {}),
        driverId: ping.driverId,
        vehicleId: ping.vehicleId ?? null,
        manifestId: ping.manifestId ?? null,
        latitude: ping.latitude.toFixed(7),
        longitude: ping.longitude.toFixed(7),
        speedKmh: ping.speedKmh !== undefined ? ping.speedKmh.toFixed(2) : null,
        heading: ping.heading !== undefined ? ping.heading.toFixed(2) : null,
        recordedAt: recordedDate,
        sourceMode: ping.sourceMode,
      })
      .onConflictDoNothing();

    const nowDate = new Date();
    let shouldUpdateLiveCoords = true;
    if (ping.sourceMode === 'OFFLINE_SYNC') {
      const [existingDriver] = await db
        .select({ lastLocationAt: drivers.lastLocationAt })
        .from(drivers)
        .where(eq(drivers.id, ping.driverId))
        .limit(1);
      shouldUpdateLiveCoords =
        !existingDriver?.lastLocationAt ||
        recordedDate.getTime() >= existingDriver.lastLocationAt.getTime();
    }

    if (shouldUpdateLiveCoords) {
      await db
        .update(drivers)
        .set({
          lastLat: ping.latitude.toFixed(7),
          lastLng: ping.longitude.toFixed(7),
          lastSpeedKmh:
            ping.speedKmh !== undefined ? ping.speedKmh.toFixed(2) : null,
          lastSeenAt: ping.sourceMode === 'OFFLINE_SYNC' ? nowDate : recordedDate,
          lastLocationAt: recordedDate,
          gpsState: 'ON',
          locationOffSince: null,
          trackingStatus,
        })
        .where(eq(drivers.id, ping.driverId));
    } else {
      await db
        .update(drivers)
        .set({ lastSeenAt: nowDate })
        .where(eq(drivers.id, ping.driverId));
    }

    return NextResponse.json({
      ok: true,
      sessionStatus: 'ACTIVE',
      driverId: ping.driverId,
      trackingStatus,
      recordedAt: recordedDate.toISOString(),
    });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Tracking ping failed' },
      { status: 500 }
    );
  }
}
