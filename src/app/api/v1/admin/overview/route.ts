import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db, auditLogs, drivers, manifests, vehicles } from '@/db';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole } from '@/lib/auth/rbac';

function isWithinDays(dateStr: string | null | undefined, days: number): boolean {
  if (!dateStr) return false;
  const targetMs = Date.parse(dateStr);
  if (Number.isNaN(targetMs)) return false;
  const nowMs = Date.now();
  const thresholdMs = nowMs + days * 24 * 60 * 60 * 1000;
  return targetMs <= thresholdMs;
}

export async function GET(request: Request) {
  try {
    const session = assertRole(getSessionFromRequest(request), ['ADMIN']);

    const [vehicleRows, driverRows, manifestRows, auditRows] = await Promise.all([
      db
        .select({ id: vehicles.id, status: vehicles.status })
        .from(vehicles)
        .where(eq(vehicles.companyId, session.companyId)),
      db
        .select({
          id: drivers.id,
          trackingStatus: drivers.trackingStatus,
          licenseExpiryDate: drivers.licenseExpiryDate,
          iqamaExpiryDate: drivers.iqamaExpiryDate,
        })
        .from(drivers)
        .where(eq(drivers.companyId, session.companyId)),
      db
        .select({ id: manifests.id, status: manifests.status })
        .from(manifests)
        .where(eq(manifests.companyId, session.companyId)),
      db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          manifestNumber: manifests.manifestNumber,
          ipAddress: auditLogs.ipAddress,
          geoLocation: auditLogs.geoLocation,
          timestamp: auditLogs.timestamp,
        })
        .from(auditLogs)
        .innerJoin(manifests, eq(auditLogs.manifestId, manifests.id))
        .where(eq(manifests.companyId, session.companyId))
        .orderBy(desc(auditLogs.timestamp))
        .limit(25),
    ]);

    const activeVehiclesCount = vehicleRows.filter(
      (v) => v.status === 'ACTIVE'
    ).length;

    const expiringSoonCount = driverRows.filter(
      (d) =>
        isWithinDays(d.licenseExpiryDate, 30) ||
        isWithinDays(d.iqamaExpiryDate, 30)
    ).length;

    const telemetry = {
      moving: driverRows.filter((d) => d.trackingStatus === 'MOVING').length,
      idle: driverRows.filter((d) => d.trackingStatus === 'IDLE').length,
      offline: driverRows.filter((d) => d.trackingStatus === 'OFFLINE').length,
    };

    const manifestSummary = {
      total: manifestRows.length,
      issued: manifestRows.filter((m) => m.status === 'ISSUED').length,
      inTransit: manifestRows.filter((m) => m.status === 'IN_TRANSIT').length,
      draft: manifestRows.filter((m) => m.status === 'DRAFT').length,
    };

    return NextResponse.json({
      ok: true,
      generatedAt: new Date().toISOString(),
      counts: {
        activeVehicles: activeVehiclesCount,
        totalVehicles: vehicleRows.length,
        totalDrivers: driverRows.length,
        expiringSoon: expiringSoonCount,
      },
      manifests: manifestSummary,
      telemetry,
      recentAuditLogs: auditRows,
    });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Failed to load admin overview' },
      { status: 500 }
    );
  }
}
