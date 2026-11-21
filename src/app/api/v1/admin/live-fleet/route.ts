import { NextResponse } from 'next/server';
import { desc, eq, inArray } from 'drizzle-orm';
import { db, driverLocations, drivers, manifests, vehicles } from '@/db';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole } from '@/lib/auth/rbac';

export interface LiveFleetUnit {
  driverId: string;
  fullNameAr: string;
  fullNameEn: string;
  mobileNumber: string;
  trackingStatus: 'MOVING' | 'IDLE' | 'OFFLINE';
  lastLat: number | null;
  lastLng: number | null;
  lastSpeedKmh: number | null;
  lastSeenAt: string | null;
  vehicle: {
    plateNumberAr: string;
    plateNumberEn: string;
    plateType: string;
  } | null;
  activeManifest: {
    manifestNumber: string;
    originCity: string;
    destinationCity: string;
    borderCrossing: string | null;
    status: string;
  } | null;
  recentTrail: Array<{
    latitude: number;
    longitude: number;
    recordedAt: string;
  }>;
}

export async function GET(request: Request) {
  try {
    const session = assertRole(getSessionFromRequest(request), ['ADMIN']);

    const driverRows = await db
      .select()
      .from(drivers)
      .where(eq(drivers.companyId, session.companyId));

    if (driverRows.length === 0) {
      return NextResponse.json({
        fleet: [] as LiveFleetUnit[],
        serverTime: new Date().toISOString(),
      });
    }

    const driverIds = driverRows.map((d) => d.id);

    const [manifestRows, vehicleRows, locationRows] = await Promise.all([
      db
        .select()
        .from(manifests)
        .where(eq(manifests.companyId, session.companyId))
        .orderBy(desc(manifests.updatedAt)),
      db
        .select()
        .from(vehicles)
        .where(eq(vehicles.companyId, session.companyId)),
      db
        .select()
        .from(driverLocations)
        .where(inArray(driverLocations.driverId, driverIds))
        .orderBy(desc(driverLocations.recordedAt))
        .limit(driverIds.length * 10),
    ]);

    const vehicleById = new Map(vehicleRows.map((v) => [v.id, v]));

    const latestManifestByDriver = new Map<string, (typeof manifestRows)[number]>();
    for (const mf of manifestRows) {
      if (!latestManifestByDriver.has(mf.driverId)) {
        latestManifestByDriver.set(mf.driverId, mf);
      }
    }

    const trailByDriver = new Map<
      string,
      Array<{ latitude: number; longitude: number; recordedAt: string }>
    >();

    for (const loc of locationRows) {
      const list = trailByDriver.get(loc.driverId) ?? [];
      if (list.length < 10) {
        list.push({
          latitude: Number(loc.latitude),
          longitude: Number(loc.longitude),
          recordedAt: loc.recordedAt.toISOString(),
        });
        trailByDriver.set(loc.driverId, list);
      }
    }

    const fleet: LiveFleetUnit[] = driverRows.map((d) => {
      const mf = latestManifestByDriver.get(d.id) ?? null;
      const veh = mf ? vehicleById.get(mf.vehicleId) ?? null : null;
      const status =
        d.trackingStatus === 'MOVING' || d.trackingStatus === 'IDLE'
          ? d.trackingStatus
          : 'OFFLINE';

      return {
        driverId: d.id,
        fullNameAr: d.fullNameAr,
        fullNameEn: d.fullNameEn,
        mobileNumber: d.mobileNumber,
        trackingStatus: status,
        lastLat: d.lastLat !== null ? Number(d.lastLat) : null,
        lastLng: d.lastLng !== null ? Number(d.lastLng) : null,
        lastSpeedKmh: d.lastSpeedKmh !== null ? Number(d.lastSpeedKmh) : null,
        lastSeenAt: d.lastSeenAt ? d.lastSeenAt.toISOString() : null,
        vehicle: veh
          ? {
              plateNumberAr: veh.plateNumberAr,
              plateNumberEn: veh.plateNumberEn,
              plateType: veh.plateType,
            }
          : null,
        activeManifest: mf
          ? {
              manifestNumber: mf.manifestNumber,
              originCity: mf.originCity,
              destinationCity: mf.destinationCity,
              borderCrossing: mf.borderCrossing,
              status: mf.status,
            }
          : null,
        recentTrail: (trailByDriver.get(d.id) ?? []).reverse(),
      };
    });

    return NextResponse.json({
      fleet,
      serverTime: new Date().toISOString(),
    });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Failed to load live fleet telemetry' },
      { status: 500 }
    );
  }
}
