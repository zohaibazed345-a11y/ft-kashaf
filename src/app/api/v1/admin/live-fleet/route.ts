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
  telemetryStatus: 'ONLINE' | 'SIGNAL_DELAYED' | 'LOCATION_OFF';
  locationState: 'ON' | 'OFF';
  gpsState: 'ON' | 'OFF' | 'PERMISSION_DENIED' | 'UNAVAILABLE';
  lastLat: number | null;
  lastLng: number | null;
  lastSpeedKmh: number | null;
  lastSeenAt: string | null;
  lastLocationAt: string | null;
  locationOffSince: string | null;
  signalDelayedSince: string | null;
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

const SIGNAL_DELAYED_THRESHOLD_MS = 30 * 1000;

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

    const serverNowMs = Date.now();
    const fleet: LiveFleetUnit[] = driverRows.map((d) => {
      const mf = latestManifestByDriver.get(d.id) ?? null;
      const veh = mf
        ? vehicleById.get(mf.vehicleId) ?? null
        : d.assignedVehicleId
          ? vehicleById.get(d.assignedVehicleId) ?? null
          : null;
      const status =
        d.trackingStatus === 'MOVING' || d.trackingStatus === 'IDLE'
          ? d.trackingStatus
          : 'OFFLINE';

      const rawGpsState = d.gpsState;
      const gpsState: 'ON' | 'OFF' | 'PERMISSION_DENIED' | 'UNAVAILABLE' =
        rawGpsState === 'OFF' ||
        rawGpsState === 'PERMISSION_DENIED' ||
        rawGpsState === 'UNAVAILABLE'
          ? rawGpsState
          : d.trackingStatus === 'LOCATION_OFF'
            ? 'OFF'
            : 'ON';

      const isExplicitlyOffline = d.trackingStatus === 'OFFLINE';
      const locationState: 'ON' | 'OFF' =
        !isExplicitlyOffline && gpsState !== 'ON' ? 'OFF' : 'ON';
      const lastSeenIso = d.lastSeenAt ? d.lastSeenAt.toISOString() : null;
      const lastLocationIso = d.lastLocationAt ? d.lastLocationAt.toISOString() : null;
      const locationOffSinceIso =
        locationState === 'OFF'
          ? (d.locationOffSince ?? d.lastSeenAt)?.toISOString() ?? null
          : null;

      const isSignalDelayed =
        d.lastSeenAt !== null &&
        serverNowMs - d.lastSeenAt.getTime() > SIGNAL_DELAYED_THRESHOLD_MS;
      const signalDelayedSinceIso = isSignalDelayed ? lastSeenIso : null;

      const telemetryStatus: 'ONLINE' | 'SIGNAL_DELAYED' | 'LOCATION_OFF' =
        !isExplicitlyOffline && locationState === 'OFF'
          ? 'LOCATION_OFF'
          : isSignalDelayed || d.lastSeenAt === null
            ? 'SIGNAL_DELAYED'
            : 'ONLINE';

      return {
        driverId: d.id,
        fullNameAr: d.fullNameAr,
        fullNameEn: d.fullNameEn,
        mobileNumber: d.mobileNumber,
        trackingStatus: status,
        telemetryStatus,
        locationState,
        gpsState,
        lastLat: d.lastLat !== null ? Number(d.lastLat) : null,
        lastLng: d.lastLng !== null ? Number(d.lastLng) : null,
        lastSpeedKmh: d.lastSpeedKmh !== null ? Number(d.lastSpeedKmh) : null,
        lastSeenAt: lastSeenIso,
        lastLocationAt: lastLocationIso,
        locationOffSince: locationOffSinceIso,
        signalDelayedSince: signalDelayedSinceIso,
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
      serverTime: new Date(serverNowMs).toISOString(),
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
