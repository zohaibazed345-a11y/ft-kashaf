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
  lastHeading: number | null;
  lastPingAgeSeconds: number | null;
  lastSeenAt: string | null;
  lastLocationAt: string | null;
  locationOffSince: string | null;
  signalDelayedSince: string | null;
  vehicle: {
    plateNumberAr: string;
    plateNumberEn: string;
    plateType: string;
    vehicleModel: string | null;
    modelYear: number | null;
    vehicleColor: string | null;
    operatingCardNumber: string | null;
  } | null;
  activeManifest: {
    manifestNumber: string;
    originCity: string;
    destinationCity: string;
    borderCrossing: string | null;
    status: string;
    pdfBlobUrl: string | null;
    sha256Hash: string | null;
  } | null;
  recentTrail: Array<{
    latitude: number;
    longitude: number;
    heading: number | null;
    speedKmh: number | null;
    recordedAt: string;
  }>;
}

const SIGNAL_DELAYED_THRESHOLD_MS = 25 * 1000;
const STALE_MOVING_THRESHOLD_MS = 45 * 1000;
const STALE_OFFLINE_THRESHOLD_MS = 2 * 60 * 1000;
const TRAIL_POINTS_PER_DRIVER = 20;

function isValidGpsCoord(
  lat: number | null | undefined,
  lng: number | null | undefined
): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  // Reject (0, 0) Null Island corrupt GPS fixes
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) return false;
  return true;
}

function isValidHeading(heading: number | null | undefined): heading is number {
  return typeof heading === 'number' && Number.isFinite(heading) && heading >= 0;
}

function computeBearingDeg(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number | null {
  const dLat = Math.abs(lat2 - lat1);
  const dLng = Math.abs(lng2 - lng1);
  // Ignore tiny GPS jitter (< ~5m)
  if (dLat < 0.00004 && dLng < 0.00004) return null;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const deltaLambda = toRad(lng2 - lng1);
  const y = Math.sin(deltaLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLambda);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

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
      // Fetch up to 12 latest breadcrumb points per driver independently so one active
      // driver can never starve other drivers' trails.
      Promise.all(
        driverIds.map((driverId) =>
          db
            .select({
              driverId: driverLocations.driverId,
              latitude: driverLocations.latitude,
              longitude: driverLocations.longitude,
              heading: driverLocations.heading,
              speedKmh: driverLocations.speedKmh,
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
      Array<{
        latitude: number;
        longitude: number;
        heading: number | null;
        speedKmh: number | null;
        recordedAt: string;
      }>
    >();

    for (const rows of perDriverLocationRows) {
      if (rows.length === 0) continue;
      const dId = rows[0].driverId;
      trailByDriver.set(
        dId,
        rows
          .map((loc) => {
            const parsedHeading = loc.heading !== null ? Number(loc.heading) : null;
            const parsedSpeed = loc.speedKmh !== null ? Number(loc.speedKmh) : null;
            return {
              latitude: Number(loc.latitude),
              longitude: Number(loc.longitude),
              heading: isValidHeading(parsedHeading)
                ? ((parsedHeading % 360) + 360) % 360
                : null,
              speedKmh:
                parsedSpeed !== null && Number.isFinite(parsedSpeed) && parsedSpeed >= 0
                  ? parsedSpeed
                  : null,
              recordedAt: loc.recordedAt.toISOString(),
            };
          })
          .filter((pt) => isValidGpsCoord(pt.latitude, pt.longitude))
      );
    }

    const serverNowMs = Date.now();
    const fleet: LiveFleetUnit[] = driverRows.map((d) => {
      const mf = latestManifestByDriver.get(d.id) ?? null;
      const veh = d.assignedVehicleId
        ? vehicleById.get(d.assignedVehicleId) ??
          (mf ? vehicleById.get(mf.vehicleId) ?? null : null)
        : mf
          ? vehicleById.get(mf.vehicleId) ?? null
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
      const coordsValid = isValidGpsCoord(parsedLat, parsedLng);

      const chronologicalTrail = (trailByDriver.get(d.id) ?? []).slice().reverse();
      let resolvedHeading: number | null = null;
      for (let i = chronologicalTrail.length - 1; i >= 0; i--) {
        const h = chronologicalTrail[i].heading;
        if (isValidHeading(h)) {
          resolvedHeading = h;
          break;
        }
      }
      if (resolvedHeading === null && chronologicalTrail.length >= 2) {
        for (let i = chronologicalTrail.length - 1; i >= 1; i--) {
          const b = computeBearingDeg(
            chronologicalTrail[i - 1].latitude,
            chronologicalTrail[i - 1].longitude,
            chronologicalTrail[i].latitude,
            chronologicalTrail[i].longitude
          );
          if (isValidHeading(b)) {
            resolvedHeading = b;
            break;
          }
        }
      }

      const parsedSpeed = d.lastSpeedKmh !== null ? Number(d.lastSpeedKmh) : null;

      return {
        driverId: d.id,
        fullNameAr: d.fullNameAr,
        fullNameEn: d.fullNameEn,
        mobileNumber: d.mobileNumber,
        trackingStatus: status,
        telemetryStatus,
        locationState,
        gpsState,
        lastLat: coordsValid ? parsedLat : null,
        lastLng: coordsValid ? parsedLng : null,
        lastSpeedKmh:
          parsedSpeed !== null && Number.isFinite(parsedSpeed) && parsedSpeed >= 0
            ? parsedSpeed
            : null,
        lastHeading: resolvedHeading,
        lastPingAgeSeconds: ageMs !== null ? Math.floor(ageMs / 1000) : null,
        lastSeenAt: lastSeenIso,
        lastLocationAt: lastLocationIso,
        locationOffSince: locationOffSinceIso,
        signalDelayedSince: signalDelayedSinceIso,
        vehicle: veh
          ? {
              plateNumberAr: veh.plateNumberAr,
              plateNumberEn: veh.plateNumberEn,
              plateType: veh.plateType,
              vehicleModel: veh.vehicleModel ?? null,
              modelYear: veh.modelYear ?? null,
              vehicleColor: veh.vehicleColor ?? null,
              operatingCardNumber: veh.operatingCardNumber ?? null,
            }
          : null,
        activeManifest: mf
          ? {
              manifestNumber: mf.manifestNumber,
              originCity: mf.originCity,
              destinationCity: mf.destinationCity,
              borderCrossing: mf.borderCrossing,
              status: mf.status,
              pdfBlobUrl: mf.pdfBlobUrl ?? null,
              sha256Hash: mf.sha256Hash ?? null,
            }
          : null,
        recentTrail: chronologicalTrail,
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
