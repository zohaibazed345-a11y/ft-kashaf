import { NextResponse } from 'next/server';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import {
  db,
  auditLogs,
  drivers,
  manifests,
  manifestPassengers,
  vehicles,
} from '@/db';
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

const STALE_MOVING_THRESHOLD_MS = 45 * 1000;
const STALE_OFFLINE_THRESHOLD_MS = 2 * 60 * 1000;

function resolveEffectiveTrackingStatus(
  driver: {
    trackingStatus: string | null;
    gpsState: string | null;
    lastSeenAt: Date | null;
  },
  serverNowMs: number
): 'MOVING' | 'IDLE' | 'OFFLINE' {
  const isExplicitlyOffline = driver.trackingStatus === 'OFFLINE';
  const ageMs =
    driver.lastSeenAt !== null
      ? Math.max(0, serverNowMs - driver.lastSeenAt.getTime())
      : null;

  if (isExplicitlyOffline || ageMs === null || ageMs > STALE_OFFLINE_THRESHOLD_MS) {
    return 'OFFLINE';
  }

  const gpsOff =
    driver.gpsState === 'OFF' ||
    driver.gpsState === 'PERMISSION_DENIED' ||
    driver.gpsState === 'UNAVAILABLE' ||
    driver.trackingStatus === 'LOCATION_OFF';

  if (gpsOff) {
    return 'IDLE';
  }

  if (driver.trackingStatus === 'MOVING') {
    return ageMs > STALE_MOVING_THRESHOLD_MS ? 'IDLE' : 'MOVING';
  }

  if (driver.trackingStatus === 'IDLE') {
    return 'IDLE';
  }

  return 'OFFLINE';
}

export async function GET(request: Request) {
  try {
    const session = assertRole(getSessionFromRequest(request), ['ADMIN']);

    const [vehicleRows, driverRows, manifestRows, auditRows, recentManifestRows] =
      await Promise.all([
        db
          .select({ id: vehicles.id, status: vehicles.status })
          .from(vehicles)
          .where(eq(vehicles.companyId, session.companyId)),
        db
          .select({
            id: drivers.id,
            trackingStatus: drivers.trackingStatus,
            gpsState: drivers.gpsState,
            lastSeenAt: drivers.lastSeenAt,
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
        db
          .select({
            id: manifests.id,
            manifestNumber: manifests.manifestNumber,
            status: manifests.status,
            originCity: manifests.originCity,
            destinationCity: manifests.destinationCity,
            borderCrossing: manifests.borderCrossing,
            checkpointName: manifests.checkpointName,
            tripType: manifests.tripType,
            umrahGroupName: manifests.umrahGroupName,
            customerName: manifests.customerName,
            tripDate: manifests.tripDate,
            tripTime: manifests.tripTime,
            hotelName: manifests.hotelName,
            flightNumber: manifests.flightNumber,
            nusukPermitNumber: manifests.nusukPermitNumber,
            operatingCardNumber: manifests.operatingCardNumber,
            driverCardNumber: manifests.driverCardNumber,
            notes: manifests.notes,
            inspectionChecklist: manifests.inspectionChecklist,
            cargoDescriptionAr: manifests.cargoDescriptionAr,
            cargoDescriptionEn: manifests.cargoDescriptionEn,
            totalWeightKg: manifests.totalWeightKg,
            sealNumber: manifests.sealNumber,
            sha256Hash: manifests.sha256Hash,
            pdfBlobUrl: manifests.pdfBlobUrl,
            manifestUrl: manifests.manifestUrl,
            createdAt: manifests.createdAt,
            driver: {
              id: drivers.id,
              fullNameAr: drivers.fullNameAr,
              fullNameEn: drivers.fullNameEn,
              identityType: drivers.identityType,
              identityNumber: drivers.identityNumber,
              nationality: drivers.nationality,
              mobileNumber: drivers.mobileNumber,
              licenseNumber: drivers.licenseNumber,
              licenseExpiryDate: drivers.licenseExpiryDate,
              driverCardNumber: drivers.driverCardNumber,
            },
            vehicle: {
              id: vehicles.id,
              plateNumberAr: vehicles.plateNumberAr,
              plateNumberEn: vehicles.plateNumberEn,
              plateType: vehicles.plateType,
              vehicleModel: vehicles.vehicleModel,
              operatingCardNumber: vehicles.operatingCardNumber,
              chassisNumber: vehicles.chassisNumber,
              sequenceNumber: vehicles.sequenceNumber,
            },
          })
          .from(manifests)
          .innerJoin(drivers, eq(manifests.driverId, drivers.id))
          .innerJoin(vehicles, eq(manifests.vehicleId, vehicles.id))
          .where(eq(manifests.companyId, session.companyId))
          .orderBy(desc(manifests.createdAt))
          .limit(6),
      ]);

    const recentIds = recentManifestRows.map((m) => m.id);
    const recentPassengerRows =
      recentIds.length > 0
        ? await db
            .select()
            .from(manifestPassengers)
            .where(inArray(manifestPassengers.manifestId, recentIds))
            .orderBy(asc(manifestPassengers.sortOrder))
        : [];
    const paxByManifest = new Map<string, typeof recentPassengerRows>();
    for (const p of recentPassengerRows) {
      const list = paxByManifest.get(p.manifestId) ?? [];
      list.push(p);
      paxByManifest.set(p.manifestId, list);
    }

    const recentManifests = recentManifestRows.map((row) => ({
      ...row,
      operatingCardNumber:
        row.operatingCardNumber ?? row.vehicle.operatingCardNumber ?? null,
      driverCardNumber:
        row.driverCardNumber ??
        row.driver.driverCardNumber ??
        row.driver.identityNumber ??
        null,
      passengers: paxByManifest.get(row.id) ?? [],
    }));

    const activeVehiclesCount = vehicleRows.filter(
      (v) => v.status === 'ACTIVE'
    ).length;

    const expiringSoonCount = driverRows.filter(
      (d) =>
        isWithinDays(d.licenseExpiryDate, 30) ||
        isWithinDays(d.iqamaExpiryDate, 30)
    ).length;

    const serverNowMs = Date.now();
    const effectiveStatuses = driverRows.map((d) =>
      resolveEffectiveTrackingStatus(d, serverNowMs)
    );

    const telemetry = {
      moving: effectiveStatuses.filter((s) => s === 'MOVING').length,
      idle: effectiveStatuses.filter((s) => s === 'IDLE').length,
      offline: effectiveStatuses.filter((s) => s === 'OFFLINE').length,
    };

    const manifestSummary = {
      total: manifestRows.length,
      issued: manifestRows.filter((m) => m.status === 'ISSUED').length,
      inTransit: manifestRows.filter((m) => m.status === 'IN_TRANSIT').length,
      draft: manifestRows.filter((m) => m.status === 'DRAFT').length,
    };

    return NextResponse.json(
      {
        ok: true,
        generatedAt: new Date(serverNowMs).toISOString(),
        counts: {
          activeVehicles: activeVehiclesCount,
          totalVehicles: vehicleRows.length,
          totalDrivers: driverRows.length,
          expiringSoon: expiringSoonCount,
        },
        manifests: manifestSummary,
        telemetry,
        recentManifests,
        recentAuditLogs: auditRows,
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
      { error: 'Failed to load admin overview' },
      { status: 500 }
    );
  }
}
