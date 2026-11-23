import { NextResponse } from 'next/server';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, companies, drivers, driverSessions, vehicles } from '@/db';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole } from '@/lib/auth/rbac';

const membershipActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('EXTEND_MONTH'),
    driverId: z.string().uuid(),
    months: z.number().int().min(1).max(12).default(1),
    rateSar: z.number().int().min(0).max(5000).default(50),
  }),
  z.object({
    action: z.literal('EXPIRE_NOW'),
    driverId: z.string().uuid(),
  }),
  z.object({
    action: z.literal('ASSIGN_COMPANY_VEHICLE'),
    driverId: z.string().uuid(),
    companyId: z.string().uuid(),
    assignedVehicleId: z.string().uuid().nullable().optional(),
  }),
]);

function isFtCompany(crNumber: string | null | undefined, nameEn: string | null | undefined): boolean {
  if (crNumber === '7054629014') return true;
  return (nameEn ?? '').toLowerCase().includes('ft international');
}

export async function GET(request: Request) {
  try {
    assertRole(getSessionFromRequest(request), ['ADMIN']);

    const [driverRows, companyRows, vehicleRows] = await Promise.all([
      db
        .select({
          id: drivers.id,
          companyId: drivers.companyId,
          fullNameEn: drivers.fullNameEn,
          fullNameAr: drivers.fullNameAr,
          identityNumber: drivers.identityNumber,
          mobileNumber: drivers.mobileNumber,
          assignedVehicleId: drivers.assignedVehicleId,
          membershipRateSar: drivers.membershipRateSar,
          membershipExpiresAt: drivers.membershipExpiresAt,
          companyNameEn: companies.nameEn,
          companyCr: companies.crNumber,
          plateNumberEn: vehicles.plateNumberEn,
          vehicleModel: vehicles.vehicleModel,
        })
        .from(drivers)
        .innerJoin(companies, eq(drivers.companyId, companies.id))
        .leftJoin(vehicles, eq(drivers.assignedVehicleId, vehicles.id))
        .orderBy(asc(drivers.fullNameEn)),
      db.select().from(companies).orderBy(asc(companies.createdAt)),
      db.select().from(vehicles).orderBy(asc(vehicles.plateNumberEn)),
    ]);

    const ftDrivers = driverRows.filter((d) => isFtCompany(d.companyCr, d.companyNameEn));
    const otherDrivers = driverRows.filter((d) => !isFtCompany(d.companyCr, d.companyNameEn));

    return NextResponse.json({
      ok: true,
      ftDrivers,
      otherDrivers,
      companies: companyRows,
      vehicles: vehicleRows,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: 'Unable to load driver directory' }, { status: 500 });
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

  const parsed = membershipActionSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid action payload' }, { status: 400 });
  }

  const body = parsed.data;
  const now = new Date();

  try {
    if (body.action === 'EXTEND_MONTH') {
      const [drv] = await db
        .select()
        .from(drivers)
        .where(eq(drivers.id, body.driverId))
        .limit(1);
      if (!drv) return NextResponse.json({ error: 'Driver not found' }, { status: 404 });

      const baseMs =
        drv.membershipExpiresAt && drv.membershipExpiresAt.getTime() > now.getTime()
          ? drv.membershipExpiresAt.getTime()
          : now.getTime();
      const nextExpiry = new Date(baseMs + body.months * 30 * 24 * 60 * 60 * 1000);

      await db
        .update(drivers)
        .set({
          membershipRateSar: body.rateSar,
          membershipExpiresAt: nextExpiry,
        })
        .where(eq(drivers.id, body.driverId));

      return NextResponse.json({ ok: true, membershipExpiresAt: nextExpiry.toISOString() });
    }

    if (body.action === 'EXPIRE_NOW') {
      const [drv] = await db
        .select({ id: drivers.id })
        .from(drivers)
        .where(eq(drivers.id, body.driverId))
        .limit(1);
      if (!drv) {
        return NextResponse.json({ error: 'Driver not found' }, { status: 404 });
      }
      const expired = new Date(Date.now() - 1000);
      await db
        .update(drivers)
        .set({ membershipExpiresAt: expired, trackingStatus: 'OFFLINE' })
        .where(eq(drivers.id, body.driverId));
      await db
        .update(driverSessions)
        .set({ status: 'CLOSED', closedAt: now })
        .where(eq(driverSessions.driverId, body.driverId));
      return NextResponse.json({ ok: true });
    }

    const [drv] = await db
      .select({ id: drivers.id })
      .from(drivers)
      .where(eq(drivers.id, body.driverId))
      .limit(1);
    if (!drv) {
      return NextResponse.json({ error: 'Driver not found' }, { status: 404 });
    }

    if (body.assignedVehicleId) {
      const [veh] = await db
        .select({ id: vehicles.id, companyId: vehicles.companyId })
        .from(vehicles)
        .where(eq(vehicles.id, body.assignedVehicleId))
        .limit(1);
      if (!veh || veh.companyId !== body.companyId) {
        return NextResponse.json(
          { error: 'Selected vehicle does not belong to the assigned company' },
          { status: 400 }
        );
      }
    }

    await db
      .update(drivers)
      .set({
        companyId: body.companyId,
        ...(body.assignedVehicleId !== undefined
          ? { assignedVehicleId: body.assignedVehicleId }
          : {}),
      })
      .where(eq(drivers.id, body.driverId));

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Update failed' }, { status: 500 });
  }
}
