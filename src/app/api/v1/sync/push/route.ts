import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, drivers, driverLocations, manifests, auditLogs } from '@/db';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole, canAccessDriverResource } from '@/lib/auth/rbac';

const syncItemSchema = z.object({
  id: z.number().int().positive(),
  idempotencyKey: z.string().uuid(),
  entityType: z.enum(['MANIFEST', 'GPS_BREADCRUMB', 'AUDIT_LOG']),
  actionType: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
  timestamp: z.number().int().positive(),
});

const pushBatchSchema = z.object({
  items: z.array(syncItemSchema).min(1).max(20),
});

const gpsPayloadSchema = z.object({
  driverId: z.string().uuid(),
  vehicleId: z.string().uuid().optional(),
  manifestId: z.string().uuid().optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  speedKmh: z.number().min(0).max(300).optional(),
  heading: z.number().min(0).max(360).optional(),
  recordedAt: z.number().int().positive(),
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

    const parsed = pushBatchSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const processedIds: number[] = [];
    const duplicatesSkipped: string[] = [];

    for (const item of parsed.data.items) {
      if (item.entityType === 'GPS_BREADCRUMB') {
        const gpsParsed = gpsPayloadSchema.safeParse(item.payload);
        if (!gpsParsed.success) continue;
        const gps = gpsParsed.data;

        if (!canAccessDriverResource(session, gps.driverId)) {
          return NextResponse.json(
            { error: 'Forbidden: cannot push telemetry for another driver' },
            { status: 403 }
          );
        }

        const recordedDate = new Date(gps.recordedAt);
        const speed = gps.speedKmh ?? 0;
        const trackingStatus = speed > 3 ? 'MOVING' : 'IDLE';

        await db
          .insert(driverLocations)
          .values({
            id: item.idempotencyKey,
            driverId: gps.driverId,
            vehicleId: gps.vehicleId ?? null,
            manifestId: gps.manifestId ?? null,
            latitude: gps.latitude.toFixed(7),
            longitude: gps.longitude.toFixed(7),
            speedKmh:
              gps.speedKmh !== undefined ? gps.speedKmh.toFixed(2) : null,
            heading: gps.heading !== undefined ? gps.heading.toFixed(2) : null,
            recordedAt: recordedDate,
            sourceMode: 'OFFLINE_SYNC',
          })
          .onConflictDoNothing();

        await db
          .update(drivers)
          .set({
            lastLat: gps.latitude.toFixed(7),
            lastLng: gps.longitude.toFixed(7),
            lastSpeedKmh:
              gps.speedKmh !== undefined ? gps.speedKmh.toFixed(2) : null,
            lastSeenAt: recordedDate,
            trackingStatus,
          })
          .where(eq(drivers.id, gps.driverId));

        processedIds.push(item.id);
        continue;
      }

      if (item.entityType === 'MANIFEST') {
        const mfParsed = manifestPayloadSchema.safeParse(item.payload);
        if (!mfParsed.success) continue;
        const mf = mfParsed.data;

        if (!canAccessDriverResource(session, mf.driverId)) {
          return NextResponse.json(
            { error: 'Forbidden: cannot push manifest for another driver' },
            { status: 403 }
          );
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
            umrahGroupName: mf.umrahGroupName ?? null,
            mutamerCount: mf.mutamerCount,
            groupNationality: mf.groupNationality ?? null,
            hotelName: mf.hotelName ?? null,
            flightNumber: mf.flightNumber ?? null,
            nusukPermitNumber: mf.nusukPermitNumber ?? mf.sealNumber ?? null,
            luggageCount: mf.luggageCount,
            checkpointName: mf.checkpointName ?? mf.borderCrossing ?? null,
            cargoDescriptionAr:
              mf.cargoDescriptionAr || mf.umrahGroupName || 'Umrah Group',
            cargoDescriptionEn: mf.cargoDescriptionEn ?? mf.umrahGroupName ?? null,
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
              status: mf.status,
              sha256Hash: mf.sha256Hash ?? null,
              pdfBlobUrl: mf.pdfBlobUrl ?? null,
              signatureBlobUrl: mf.signatureBlobUrl ?? null,
              updatedAt: new Date(),
            },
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
    }

    return NextResponse.json({
      ok: true,
      processedIds,
      duplicatesSkipped,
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
