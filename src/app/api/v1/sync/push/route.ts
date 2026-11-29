import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  db,
  drivers,
  driverLocations,
  driverSessions,
  manifests,
  manifestPassengers,
  vehicles,
  auditLogs,
  DEFAULT_INSPECTION_CHECKLIST,
} from '@/db';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole, canAccessDriverResource } from '@/lib/auth/rbac';
import {
  mirrorManifestToAppsScript,
  sanitizeOperatingCardNumber,
} from '@/lib/sync/apps-script-webhook';

const syncItemSchema = z.object({
  id: z.number().int().positive(),
  idempotencyKey: z.string().uuid(),
  entityType: z.enum(['MANIFEST', 'GPS_BREADCRUMB', 'AUDIT_LOG']),
  actionType: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
  timestamp: z.number().int().positive(),
});

const pushBatchSchema = z.object({
  items: z.array(syncItemSchema).min(1).max(50),
});

const gpsPayloadSchema = z.object({
  driverId: z.string().uuid(),
  driverSessionId: z.string().uuid().optional(),
  deviceId: z.string().max(120).optional(),
  vehicleId: z.string().uuid().optional(),
  manifestId: z.string().uuid().optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  speedKmh: z.number().min(0).max(300).optional(),
  heading: z.number().min(0).max(360).optional(),
  accuracy: z.number().min(0).optional(),
  recordedAt: z.union([z.number().int().positive(), z.string()]),
});

const inspectionChecklistSchema = z
  .object({
    inspFuelGauge: z.boolean().default(true),
    inspTempGauge: z.boolean().default(true),
    inspOilPressure: z.boolean().default(true),
    inspEngineLight: z.boolean().default(true),
    inspAbsLight: z.boolean().default(true),
    inspWarningLights: z.boolean().default(true),
    inspTires: z.boolean().default(true),
    inspHeadlights: z.boolean().default(true),
    inspSignals: z.boolean().default(true),
    inspGlassMirrors: z.boolean().default(true),
    inspNoLeaks: z.boolean().default(true),
    inspFireExtinguisher: z.boolean().default(true),
    inspWarningTriangle: z.boolean().default(true),
    inspFirstAid: z.boolean().default(true),
    inspHammer: z.boolean().default(true),
    inspSeatbelts: z.boolean().default(true),
  })
  .optional();

const passengerItemSchema = z.object({
  fullName: z.string().trim().min(1).max(200),
  passportNo: z.string().trim().min(1).max(50),
  nationality: z.string().trim().min(1).max(80),
  visaType: z.string().trim().max(60).default('UMRAH'),
});

const manifestPayloadSchema = z.object({
  manifestId: z.string().uuid(),
  manifestNumber: z.string().min(5),
  driverId: z.string().uuid(),
  vehicleId: z.string().uuid(),
  originCity: z.string().min(2),
  destinationCity: z.string().min(2),
  borderCrossing: z.string().nullable().optional(),
  tripType: z.string().default('AIRPORT_PICKUP'),
  umrahGroupName: z.string().nullable().optional(),
  mutamerCount: z.coerce.number().int().min(0).default(0),
  groupNationality: z.string().nullable().optional(),
  hotelName: z.string().nullable().optional(),
  flightNumber: z.string().nullable().optional(),
  nusukPermitNumber: z.string().nullable().optional(),
  luggageCount: z.coerce.number().int().min(0).default(0),
  checkpointName: z.string().nullable().optional(),
  // Journey Manifest (Trips Sheet) fields
  tripDate: z.string().nullable().optional(),
  tripTime: z.string().nullable().optional(),
  customerName: z.string().nullable().optional(),
  operatingCardNumber: z.string().nullable().optional(),
  driverCardNumber: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  manifestRequest: z.string().nullable().optional(),
  manifestStatus: z.string().nullable().optional(),
  manifestUrl: z.string().nullable().optional(),
  inspectionChecklist: inspectionChecklistSchema,
  passengers: z.array(passengerItemSchema).max(45).optional(),
  cargoDescriptionAr: z.string().optional().default(''),
  cargoDescriptionEn: z.string().nullable().optional(),
  totalWeightKg: z.union([z.number(), z.string()]).optional().default(0),
  sealNumber: z.string().nullable().optional(),
  status: z.string().default('ISSUED'),
  sha256Hash: z.string().max(64).optional(),
  pdfBlobUrl: z.string().optional(),
  signatureBlobUrl: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    const parsed = pushBatchSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const rawJwtSession = getSessionFromRequest(request);
    const session = rawJwtSession
      ? assertRole(rawJwtSession, ['ADMIN', 'DRIVER'])
      : null;

    // Non-GPS sync items strictly require a valid JWT session
    const hasNonGpsItem = parsed.data.items.some(
      (it) => it.entityType !== 'GPS_BREADCRUMB'
    );
    if (!session && hasNonGpsItem) {
      return NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 }
      );
    }

    // Cache validated driver sessions within this batch to avoid redundant DB lookups
    const verifiedSessionCache = new Map<string, boolean>();

    const processedIds: number[] = [];
    const duplicatesSkipped: string[] = [];
    const itemErrors: Array<{ id: number; error: string }> = [];

    for (const item of parsed.data.items) {
      try {
        if (item.entityType === 'GPS_BREADCRUMB') {
          const gpsParsed = gpsPayloadSchema.safeParse(item.payload);
          if (!gpsParsed.success) {
            processedIds.push(item.id);
            continue;
          }
          const gps = gpsParsed.data;

          if (session) {
            if (!canAccessDriverResource(session, gps.driverId)) {
              processedIds.push(item.id);
              continue;
            }
          } else if (!gps.driverSessionId) {
            return NextResponse.json(
              { ok: false, sessionStatus: 'CLOSED', error: 'Authentication required' },
              { status: 401 }
            );
          }

          if (gps.driverSessionId) {
            const cacheKey = `${gps.driverSessionId}:${gps.driverId}:${gps.deviceId ?? ''}`;
            let isValidSess = verifiedSessionCache.get(cacheKey);
            if (isValidSess === undefined) {
              const [sess] = await db
                .select()
                .from(driverSessions)
                .where(
                  and(
                    eq(driverSessions.id, gps.driverSessionId),
                    eq(driverSessions.driverId, gps.driverId)
                  )
                )
                .limit(1);
              isValidSess = Boolean(
                sess &&
                  sess.status === 'APPROVED' &&
                  (!sess.deviceId || !gps.deviceId || sess.deviceId === gps.deviceId)
              );
              verifiedSessionCache.set(cacheKey, isValidSess);
            }
            if (!isValidSess) {
              return NextResponse.json(
                { ok: false, sessionStatus: 'CLOSED' },
                { status: 401 }
              );
            }
          }

          const recordedDate = new Date(gps.recordedAt);
          if (Number.isNaN(recordedDate.getTime())) {
            processedIds.push(item.id);
            continue;
          }
          const speed = gps.speedKmh ?? 0;
          const trackingStatus = speed > 3 ? 'MOVING' : 'IDLE';

          // Avoid FK violation if the manifest hasn't been synced to Neon yet
          let safeManifestId: string | null = null;
          if (gps.manifestId) {
            const [mfExists] = await db
              .select({ id: manifests.id })
              .from(manifests)
              .where(eq(manifests.id, gps.manifestId))
              .limit(1);
            safeManifestId = mfExists ? gps.manifestId : null;
          }

          await db
            .insert(driverLocations)
            .values({
              id: item.idempotencyKey,
              driverId: gps.driverId,
              vehicleId: gps.vehicleId ?? null,
              manifestId: safeManifestId,
              latitude: gps.latitude.toFixed(7),
              longitude: gps.longitude.toFixed(7),
              speedKmh:
                gps.speedKmh !== undefined ? gps.speedKmh.toFixed(2) : null,
              heading: gps.heading !== undefined ? gps.heading.toFixed(2) : null,
              recordedAt: recordedDate,
              sourceMode: 'OFFLINE_SYNC',
            })
            .onConflictDoNothing();

          // Preserve newer live coordinates while keeping lastSeenAt accurate when flushing older offline points
          const [existingDriver] = await db
            .select({ lastLocationAt: drivers.lastLocationAt })
            .from(drivers)
            .where(eq(drivers.id, gps.driverId))
            .limit(1);

          const isNewerLocation =
            !existingDriver?.lastLocationAt ||
            recordedDate.getTime() >= existingDriver.lastLocationAt.getTime();
          const nowDate = new Date();

          if (isNewerLocation) {
            await db
              .update(drivers)
              .set({
                lastLat: gps.latitude.toFixed(7),
                lastLng: gps.longitude.toFixed(7),
                lastSpeedKmh:
                  gps.speedKmh !== undefined ? gps.speedKmh.toFixed(2) : null,
                lastLocationAt: recordedDate,
                lastSeenAt: nowDate,
                gpsState: 'ON',
                locationOffSince: null,
                trackingStatus,
              })
              .where(eq(drivers.id, gps.driverId));
          } else {
            await db
              .update(drivers)
              .set({ lastSeenAt: nowDate })
              .where(eq(drivers.id, gps.driverId));
          }

          processedIds.push(item.id);
          continue;
        }

        if (item.entityType === 'MANIFEST') {
          if (!session) {
            return NextResponse.json(
              { error: 'Authentication required' },
              { status: 401 }
            );
          }
          const mfParsed = manifestPayloadSchema.safeParse(item.payload);
          if (!mfParsed.success) {
            itemErrors.push({
              id: item.id,
              error: 'Invalid manifest payload schema',
            });
            processedIds.push(item.id);
            continue;
          }
          const mf = mfParsed.data;

          if (!canAccessDriverResource(session, mf.driverId)) {
            processedIds.push(item.id);
            continue;
          }

          const [existingAudit] = await db
            .select({ id: auditLogs.id })
            .from(auditLogs)
            .where(eq(auditLogs.id, item.idempotencyKey))
            .limit(1);

          if (existingAudit) {
            duplicatesSkipped.push(item.idempotencyKey);
            processedIds.push(item.id);
            continue;
          }

          const checklist = mf.inspectionChecklist ?? DEFAULT_INSPECTION_CHECKLIST;

          const [vehicleRow] = await db
            .select({ operatingCardNumber: vehicles.operatingCardNumber })
            .from(vehicles)
            .where(eq(vehicles.id, mf.vehicleId))
            .limit(1);

          const resolvedOperatingCard = sanitizeOperatingCardNumber(
            mf.operatingCardNumber,
            vehicleRow?.operatingCardNumber ?? null,
            mf.driverCardNumber
          );

          await db
            .insert(manifests)
            .values({
              id: mf.manifestId,
              manifestNumber: mf.manifestNumber,
              companyId: session.companyId,
              driverId: mf.driverId,
              vehicleId: mf.vehicleId,
              originCity: mf.originCity,
              destinationCity: mf.destinationCity,
              borderCrossing: mf.borderCrossing ?? mf.checkpointName ?? null,
              tripType: mf.tripType,
              umrahGroupName: mf.umrahGroupName ?? mf.customerName ?? null,
              mutamerCount:
                mf.mutamerCount || (mf.passengers ? mf.passengers.length : 0),
              groupNationality: mf.groupNationality ?? null,
              hotelName: mf.hotelName ?? null,
              flightNumber: mf.flightNumber ?? null,
              nusukPermitNumber: mf.nusukPermitNumber ?? mf.sealNumber ?? null,
              luggageCount: mf.luggageCount,
              checkpointName: mf.checkpointName ?? mf.borderCrossing ?? null,
              tripDate: mf.tripDate ?? null,
              tripTime: mf.tripTime ?? null,
              customerName: mf.customerName ?? mf.umrahGroupName ?? null,
              operatingCardNumber: resolvedOperatingCard,
              driverCardNumber: mf.driverCardNumber ?? null,
              notes: mf.notes ?? null,
              manifestRequest: mf.manifestRequest ?? 'REQUESTED',
              manifestStatus: mf.manifestStatus ?? mf.status,
              manifestUrl: mf.manifestUrl ?? mf.pdfBlobUrl ?? null,
              inspectionChecklist: checklist,
              cargoDescriptionAr:
                mf.cargoDescriptionAr ||
                mf.umrahGroupName ||
                mf.customerName ||
                'Umrah Group',
              cargoDescriptionEn:
                mf.cargoDescriptionEn ??
                mf.umrahGroupName ??
                mf.customerName ??
                null,
              totalWeightKg: String(mf.totalWeightKg ?? 0),
              sealNumber: mf.sealNumber ?? mf.nusukPermitNumber ?? null,
              status: mf.status,
              sha256Hash: mf.sha256Hash ?? null,
              pdfBlobUrl: mf.pdfBlobUrl ?? null,
              signatureBlobUrl: mf.signatureBlobUrl ?? null,
              updatedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: manifests.id,
              set: {
                originCity: mf.originCity,
                destinationCity: mf.destinationCity,
                borderCrossing: mf.borderCrossing ?? mf.checkpointName ?? null,
                tripType: mf.tripType,
                umrahGroupName: mf.umrahGroupName ?? mf.customerName ?? null,
                mutamerCount:
                  mf.mutamerCount || (mf.passengers ? mf.passengers.length : 0),
                groupNationality: mf.groupNationality ?? null,
                hotelName: mf.hotelName ?? null,
                flightNumber: mf.flightNumber ?? null,
                nusukPermitNumber: mf.nusukPermitNumber ?? mf.sealNumber ?? null,
                luggageCount: mf.luggageCount,
                checkpointName: mf.checkpointName ?? mf.borderCrossing ?? null,
                status: mf.status,
                tripDate: mf.tripDate ?? null,
                tripTime: mf.tripTime ?? null,
                customerName: mf.customerName ?? mf.umrahGroupName ?? null,
                operatingCardNumber: resolvedOperatingCard,
                driverCardNumber: mf.driverCardNumber ?? null,
                notes: mf.notes ?? null,
                manifestRequest: mf.manifestRequest ?? 'REQUESTED',
                manifestStatus: mf.manifestStatus ?? mf.status,
                manifestUrl: mf.manifestUrl ?? mf.pdfBlobUrl ?? null,
                inspectionChecklist: checklist,
                cargoDescriptionAr:
                  mf.cargoDescriptionAr ||
                  mf.umrahGroupName ||
                  mf.customerName ||
                  'Umrah Group',
                cargoDescriptionEn:
                  mf.cargoDescriptionEn ??
                  mf.umrahGroupName ??
                  mf.customerName ??
                  null,
                sealNumber: mf.sealNumber ?? mf.nusukPermitNumber ?? null,
                sha256Hash: mf.sha256Hash ?? null,
                pdfBlobUrl: mf.pdfBlobUrl ?? null,
                signatureBlobUrl: mf.signatureBlobUrl ?? null,
                updatedAt: new Date(),
              },
            });

          if (Array.isArray(mf.passengers)) {
            await db
              .delete(manifestPassengers)
              .where(eq(manifestPassengers.manifestId, mf.manifestId));

            if (mf.passengers.length > 0) {
              await db.insert(manifestPassengers).values(
                mf.passengers.slice(0, 45).map((p, idx) => ({
                  manifestId: mf.manifestId,
                  fullName: p.fullName,
                  passportNo: p.passportNo,
                  nationality: p.nationality,
                  visaType: p.visaType || 'UMRAH',
                  sortOrder: idx + 1,
                }))
              );
            }
          }

          void mirrorManifestToAppsScript({
            manifestId: mf.manifestId,
            manifestNumber: mf.manifestNumber,
            tripDate: mf.tripDate,
            tripTime: mf.tripTime,
            customerName: mf.customerName ?? mf.umrahGroupName,
            originCity: mf.originCity,
            destinationCity: mf.destinationCity,
            driverId: mf.driverId,
            vehicleId: mf.vehicleId,
            operatingCardNumber: resolvedOperatingCard,
            driverCardNumber: mf.driverCardNumber,
            notes: mf.notes,
            manifestRequest: mf.manifestRequest ?? 'REQUESTED',
            manifestStatus: mf.manifestStatus ?? mf.status,
            manifestUrl: mf.manifestUrl ?? mf.pdfBlobUrl,
            umrahGroupName: mf.umrahGroupName,
            mutamerCount:
              mf.mutamerCount || (mf.passengers ? mf.passengers.length : 0),
            hotelName: mf.hotelName,
            inspectionChecklist: checklist,
            passengers: mf.passengers,
          });

          await db
            .insert(auditLogs)
            .values({
              id: item.idempotencyKey,
              manifestId: mf.manifestId,
              actorId: session.userId,
              action: 'SYNCED',
              timestamp: new Date(item.timestamp),
            })
            .onConflictDoNothing();

          processedIds.push(item.id);
        }
      } catch (itemErr: unknown) {
        itemErrors.push({
          id: item.id,
          error:
            itemErr instanceof Error ? itemErr.message : 'Item sync failed',
        });
      }
    }

    return NextResponse.json({
      ok: true,
      processedIds,
      duplicatesSkipped,
      itemErrors,
      syncedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Sync push failed' },
      { status: 500 }
    );
  }
}
