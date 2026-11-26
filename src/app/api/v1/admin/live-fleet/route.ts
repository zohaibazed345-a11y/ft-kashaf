import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db, driverLocations, drivers, manifests, vehicles } from '@/db';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole } from '@/lib/auth/rbac';

export interface LiveFleetUnit {
  driverId: string;
  fullNameAr: string;
  fullNameEn: string;
  mobileNumber: string;
  trackingStatus: 'MOVING' | 'IDLE' | 'OFFLINE';
  telemetryStatus: 'ONLINE' | 'SIGNAL_DELAYED' | 'LOCATION_OFF' | 'OFFLINE';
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

const SIGNAL_DELAYED_THRESHOLD_MS = 25 * 1000;
const STALE_MOVING_THRESHOLD_MS = 45 * 1000;
const STALE_OFFLINE_THRESHOLD_MS = 2 * 60 * 1000;
const TRAIL_POINTS_PER_DRIVER = 10;

export async function GET(request: Request) {
  try {
    const session = assertRole(getSessionFromRequest(request), ['ADMIN']);

    const driverRows = await db
      .select()
      .from(drivers)
      .where(eq(drivers.companyId, session.companyId));

    if (driverRows.length === 0) {
      return NextResponse.json(
        {
          fleet: [] as LiveFleetUnit[],
          serverTime: new Date().toISOString(),
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const driverIds = driverRows.map((d) => d.id);

    const [manifestRows, vehicleRows, perDriverLocationRows] = await Promise.all([
      db
        .select()
        .from(manifests)
        .where(eq(manifests.companyId, session.companyId))
        .orderBy(desc(manifests.updatedAt)),
      db
        .select()
        .from(vehicles)
        .where(eq(vehicles.companyId, session.companyId)),
      // Fetch up to 10 latest breadcrumb points per driver independently so one active
      // driver can never starve other drivers' trails.
      Promise.all(
        driverIds.map((driverId) =>
          db
            .select({
              driverId: driverLocations.driverId,
              latitude: driverLocations.latitude,
              longitude: driverLocations.longitude,
              recordedAt: driverLocations.recordedAt,
            })
            .from(driverLocations)
            .where(eq(driverLocations.driverId, driverId))
            .orderBy(desc(driverLocations.recordedAt))
            .limit(TRAIL_POINTS_PER_DRIVER)
        )
      ),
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

    for (const rows of perDriverLocationRows) {
      if (rows.length === 0) continue;
      const dId = rows[0].driverId;
      trailByDriver.set(
        dId,
        rows
          .map((loc) => ({
            latitude: Number(loc.latitude),
            longitude: Number(loc.longitude),
            recordedAt: loc.recordedAt.toISOString(),
          }))
          .filter(
            (pt) => Number.isFinite(pt.latitude) && Number.isFinite(pt.longitude)
          )
      );
    }

    const serverNowMs = Date.now();
    const fleet: LiveFleetUnit[] = driverRows.map((d) => {
      const mf = latestManifestByDriver.get(d.id) ?? null;
      const veh = mf
        ? vehicleById.get(mf.vehicleId) ?? null
        : d.assignedVehicleId
          ? vehicleById.get(d.assignedVehicleId) ?? null
          : null;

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
      const ageMs =
        d.lastSeenAt !== null ? Math.max(0, serverNowMs - d.lastSeenAt.getTime()) : null;
      const isStaleOffline =
        isExplicitlyOffline || ageMs === null || ageMs > STALE_OFFLINE_THRESHOLD_MS;
      const isStaleMoving = ageMs === null || ageMs > STALE_MOVING_THRESHOLD_MS;

      // Never show stale MOVING when lastSeenAt > 45s or gpsState !== 'ON'.
      const status: 'MOVING' | 'IDLE' | 'OFFLINE' = isStaleOffline
        ? 'OFFLINE'
        : gpsState !== 'ON'
          ? 'IDLE'
          : d.trackingStatus === 'MOVING'
            ? isStaleMoving
              ? 'IDLE'
              : 'MOVING'
            : d.trackingStatus === 'IDLE'
              ? 'IDLE'
              : 'OFFLINE';

      const locationState: 'ON' | 'OFF' =
        !isExplicitlyOffline && gpsState !== 'ON' ? 'OFF' : 'ON';
      const lastSeenIso = d.lastSeenAt ? d.lastSeenAt.toISOString() : null;
      const lastLocationIso = d.lastLocationAt ? d.lastLocationAt.toISOString() : null;
      const locationOffSinceIso =
        locationState === 'OFF'
          ? (d.locationOffSince ?? d.lastSeenAt)?.toISOString() ?? null
          : null;

      const isSignalDelayed =
        !isExplicitlyOffline &&
        ageMs !== null &&
        ageMs > SIGNAL_DELAYED_THRESHOLD_MS;
      const signalDelayedSinceIso = isSignalDelayed ? lastSeenIso : null;

      const telemetryStatus: 'ONLINE' | 'SIGNAL_DELAYED' | 'LOCATION_OFF' | 'OFFLINE' =
        !isExplicitlyOffline && locationState === 'OFF'
          ? 'LOCATION_OFF'
          : isStaleOffline
            ? 'OFFLINE'
            : isSignalDelayed
              ? 'SIGNAL_DELAYED'
              : 'ONLINE';

      const parsedLat = d.lastLat !== null ? Number(d.lastLat) : null;
      const parsedLng = d.lastLng !== null ? Number(d.lastLng) : null;

      return {
        driverId: d.id,
        fullNameAr: d.fullNameAr,
        fullNameEn: d.fullNameEn,
        mobileNumber: d.mobileNumber,
        trackingStatus: status,
        telemetryStatus,
        locationState,
        gpsState,
        lastLat: parsedLat !== null && Number.isFinite(parsedLat) ? parsedLat : null,
        lastLng: parsedLng !== null && Number.isFinite(parsedLng) ? parsedLng : null,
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

    return NextResponse.json(
      {
        fleet,
        serverTime: new Date(serverNowMs).toISOString(),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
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
