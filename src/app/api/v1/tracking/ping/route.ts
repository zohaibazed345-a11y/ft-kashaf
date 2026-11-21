import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, drivers, driverLocations } from '@/db';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole, canAccessDriverResource } from '@/lib/auth/rbac';

const trackingPingSchema = z.object({
  driverId: z.string().uuid(),
  vehicleId: z.string().uuid().optional(),
  manifestId: z.string().uuid().optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  speedKmh: z.number().min(0).max(300).optional(),
  heading: z.number().min(0).max(360).optional(),
  recordedAt: z.union([z.number().int().positive(), z.string()]).optional(),
  sourceMode: z.enum(['REALTIME', 'OFFLINE_SYNC']).default('REALTIME'),
});

export async function POST(request: Request) {
  try {
    const session = assertRole(getSessionFromRequest(request), [
      'ADMIN',
      'DRIVER',
    ]);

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
    if (!canAccessDriverResource(session, ping.driverId)) {
      return NextResponse.json(
        { error: 'Forbidden: cannot submit telemetry for another driver' },
        { status: 403 }
      );
    }

    const recordedDate =
      ping.recordedAt !== undefined ? new Date(ping.recordedAt) : new Date();
    const speed = ping.speedKmh ?? 0;
    const trackingStatus = speed > 3 ? 'MOVING' : 'IDLE';

    await db.insert(driverLocations).values({
      driverId: ping.driverId,
      vehicleId: ping.vehicleId ?? null,
      manifestId: ping.manifestId ?? null,
      latitude: ping.latitude.toFixed(7),
      longitude: ping.longitude.toFixed(7),
      speedKmh: ping.speedKmh !== undefined ? ping.speedKmh.toFixed(2) : null,
      heading: ping.heading !== undefined ? ping.heading.toFixed(2) : null,
      recordedAt: recordedDate,
      sourceMode: ping.sourceMode,
    });

    await db
      .update(drivers)
      .set({
        lastLat: ping.latitude.toFixed(7),
        lastLng: ping.longitude.toFixed(7),
        lastSpeedKmh:
          ping.speedKmh !== undefined ? ping.speedKmh.toFixed(2) : null,
        lastSeenAt: recordedDate,
        trackingStatus,
      })
      .where(eq(drivers.id, ping.driverId));

    return NextResponse.json({
      ok: true,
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
