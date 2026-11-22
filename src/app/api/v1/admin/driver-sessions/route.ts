import { NextResponse } from 'next/server';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db, drivers, driverSessions, vehicles } from '@/db';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole } from '@/lib/auth/rbac';

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('APPROVE'),
    sessionId: z.string().uuid(),
  }),
  z.object({
    action: z.literal('REJECT'),
    sessionId: z.string().uuid(),
  }),
  z.object({
    action: z.literal('CLOSE'),
    sessionId: z.string().uuid(),
  }),
  z.object({
    action: z.literal('CLOSE_ALL'),
  }),
]);

export async function GET(request: Request) {
  try {
    assertRole(getSessionFromRequest(request), ['ADMIN']);
    const rows = await db
      .select({
        id: driverSessions.id,
        driverId: driverSessions.driverId,
        iqamaNumber: driverSessions.iqamaNumber,
        status: driverSessions.status,
        deviceInfo: driverSessions.deviceInfo,
        requestedAt: driverSessions.requestedAt,
        approvedAt: driverSessions.approvedAt,
        driverNameEn: drivers.fullNameEn,
        driverNameAr: drivers.fullNameAr,
        mobileNumber: drivers.mobileNumber,
        trackingStatus: drivers.trackingStatus,
        lastLat: drivers.lastLat,
        lastLng: drivers.lastLng,
        lastSeenAt: drivers.lastSeenAt,
        plateNumberEn: vehicles.plateNumberEn,
        vehicleModel: vehicles.vehicleModel,
      })
      .from(driverSessions)
      .innerJoin(drivers, eq(driverSessions.driverId, drivers.id))
      .leftJoin(vehicles, eq(drivers.assignedVehicleId, vehicles.id))
      .where(inArray(driverSessions.status, ['PENDING', 'APPROVED']))
      .orderBy(desc(driverSessions.requestedAt));

    return NextResponse.json({
      ok: true,
      pending: rows.filter((r) => r.status === 'PENDING'),
      active: rows.filter((r) => r.status === 'APPROVED'),
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: 'Unable to load driver sessions' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    assertRole(getSessionFromRequest(request), ['ADMIN']);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = actionSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid action payload' }, { status: 400 });
  }

  const body = parsed.data;
  const now = new Date();

  try {
    if (body.action === 'CLOSE_ALL') {
      await db
        .update(driverSessions)
        .set({ status: 'CLOSED', closedAt: now })
        .where(inArray(driverSessions.status, ['PENDING', 'APPROVED']));
      await db.update(drivers).set({ trackingStatus: 'OFFLINE' });
      return NextResponse.json({ ok: true });
    }

    const [target] = await db
      .select()
      .from(driverSessions)
      .where(eq(driverSessions.id, body.sessionId))
      .limit(1);

    if (!target) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }

    if (body.action === 'APPROVE') {
      // Single-device lock: immediately revoke any other active session for this driver
      await db
        .update(driverSessions)
        .set({ status: 'CLOSED', closedAt: now })
        .where(
          and(
            eq(driverSessions.driverId, target.driverId),
            eq(driverSessions.status, 'APPROVED'),
            ne(driverSessions.id, target.id)
          )
        );
      await db
        .update(driverSessions)
        .set({ status: 'APPROVED', approvedAt: now, closedAt: null })
        .where(eq(driverSessions.id, target.id));
      await db
        .update(drivers)
        .set({ trackingStatus: 'IDLE', lastSeenAt: now })
        .where(eq(drivers.id, target.driverId));
    } else if (body.action === 'REJECT') {
      await db
        .update(driverSessions)
        .set({ status: 'REJECTED', closedAt: now })
        .where(eq(driverSessions.id, target.id));
    } else if (body.action === 'CLOSE') {
      await db
        .update(driverSessions)
        .set({ status: 'CLOSED', closedAt: now })
        .where(eq(driverSessions.id, target.id));
      await db
        .update(drivers)
        .set({ trackingStatus: 'OFFLINE' })
        .where(eq(drivers.id, target.driverId));
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: 'Failed to update driver session' },
      { status: 500 }
    );
  }
}
