import { NextResponse } from 'next/server';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import {
  db,
  DEFAULT_INSPECTION_CHECKLIST,
  drivers,
  manifests,
  manifestPassengers,
  vehicles,
} from '@/db';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole } from '@/lib/auth/rbac';
import {
  UMRAH_STANDARD_CORRIDORS,
  generateKashafManifestNumber,
} from '@/lib/compliance/ksa-corridors';
import { sanitizeOperatingCardNumber } from '@/lib/sync/apps-script-webhook';

const dispatchTripSchema = z.object({
  driverId: z.string().uuid(),
  vehicleId: z.string().uuid(),
  customerName: z.string().trim().min(2),
  originCity: z.string().trim().min(2),
  destinationCity: z.string().trim().min(2),
  borderCrossing: z.string().trim().max(100).nullable().optional(),
  tripType: z.string().trim().max(30).optional(),
  operatingCardNumber: z.string().trim().max(80).nullable().optional(),
  driverCardNumber: z.string().trim().max(80).nullable().optional(),
  tripDate: z.string().trim().optional(),
  tripTime: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  passengers: z
    .array(
      z.object({
        fullName: z.string().trim().min(1).max(200),
        passportNo: z.string().trim().min(1).max(50),
        nationality: z.string().trim().min(1).max(80),
        visaType: z.string().trim().max(60).default('UMRAH'),
      })
    )
    .max(45)
    .default([]),
});

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(request: Request) {
  try {
    const session = assertRole(getSessionFromRequest(request), ['ADMIN']);

    const url = new URL(request.url);
    const statusFilter = url.searchParams.get('status')?.trim();
    const borderFilter = url.searchParams.get('borderCrossing')?.trim();
    const search = url.searchParams.get('search')?.trim().toLowerCase();
    const format = url.searchParams.get('format')?.trim().toLowerCase();

    const rows = await db
      .select({
        id: manifests.id,
        manifestNumber: manifests.manifestNumber,
        status: manifests.status,
        originCity: manifests.originCity,
        destinationCity: manifests.destinationCity,
        borderCrossing: manifests.borderCrossing,
        tripType: manifests.tripType,
        umrahGroupName: manifests.umrahGroupName,
        mutamerCount: manifests.mutamerCount,
        groupNationality: manifests.groupNationality,
        hotelName: manifests.hotelName,
        flightNumber: manifests.flightNumber,
        nusukPermitNumber: manifests.nusukPermitNumber,
        luggageCount: manifests.luggageCount,
        checkpointName: manifests.checkpointName,
        tripDate: manifests.tripDate,
        tripTime: manifests.tripTime,
        customerName: manifests.customerName,
        operatingCardNumber: manifests.operatingCardNumber,
        driverCardNumber: manifests.driverCardNumber,
        notes: manifests.notes,
        manifestRequest: manifests.manifestRequest,
        manifestStatus: manifests.manifestStatus,
        manifestUrl: manifests.manifestUrl,
        inspectionChecklist: manifests.inspectionChecklist,
        cargoDescriptionAr: manifests.cargoDescriptionAr,
        cargoDescriptionEn: manifests.cargoDescriptionEn,
        totalWeightKg: manifests.totalWeightKg,
        sealNumber: manifests.sealNumber,
        sha256Hash: manifests.sha256Hash,
        pdfBlobUrl: manifests.pdfBlobUrl,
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
          modelYear: vehicles.modelYear,
          vehicleColor: vehicles.vehicleColor,
          operatingCardNumber: vehicles.operatingCardNumber,
          operatingCardIssueDate: vehicles.operatingCardIssueDate,
          operatingCardExpiryDate: vehicles.operatingCardExpiryDate,
          chassisNumber: vehicles.chassisNumber,
          sequenceNumber: vehicles.sequenceNumber,
        },
      })
      .from(manifests)
      .innerJoin(drivers, eq(manifests.driverId, drivers.id))
      .innerJoin(vehicles, eq(manifests.vehicleId, vehicles.id))
      .where(eq(manifests.companyId, session.companyId))
      .orderBy(desc(manifests.createdAt));

    const allManifestIds = rows.map((m) => m.id);
    const passengerRows =
      allManifestIds.length > 0
        ? await db
            .select()
            .from(manifestPassengers)
            .where(inArray(manifestPassengers.manifestId, allManifestIds))
            .orderBy(asc(manifestPassengers.sortOrder))
        : [];

    const passengersByManifest = new Map<string, typeof passengerRows>();
    for (const p of passengerRows) {
      const list = passengersByManifest.get(p.manifestId) ?? [];
      list.push(p);
      passengersByManifest.set(p.manifestId, list);
    }

    const filtered = rows.filter((row) => {
      if (statusFilter && statusFilter !== 'ALL' && row.status !== statusFilter) {
        return false;
      }
      if (
        borderFilter &&
        borderFilter !== 'ALL' &&
        (row.borderCrossing ?? '') !== borderFilter
      ) {
        return false;
      }
      if (search) {
        const paxList = passengersByManifest.get(row.id) ?? [];
        const passengerHaystack = paxList
          .map((p) => `${p.fullName} ${p.passportNo} ${p.nationality}`)
          .join(' ');
        const haystack = [
          row.manifestNumber,
          row.customerName ?? '',
          row.umrahGroupName ?? '',
          row.originCity,
          row.destinationCity,
          row.borderCrossing ?? '',
          row.checkpointName ?? '',
          row.driver.fullNameEn,
          row.driver.fullNameAr,
          row.driver.identityNumber,
          row.driver.mobileNumber,
          row.vehicle.plateNumberEn,
          row.vehicle.plateNumberAr,
          row.vehicle.vehicleModel ?? '',
          passengerHaystack,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    if (format === 'csv') {
      const headers = [
        'Manifest Number',
        'Status',
        'Trip Type',
        'Customer / Umrah Group',
        'Mutamer Count',
        'Nationality',
        'Hotel',
        'Flight #',
        'Nusuk Permit #',
        'Pickup Hub',
        'Drop-off Hub',
        'Checkpoint / Miqat',
        'Driver (EN)',
        'Driver ID',
        'Driver Mobile',
        'Plate (EN)',
        'Operating Card',
        'SHA-256 Hash',
        'Created At',
      ];

      const lines = [
        headers.join(','),
        ...filtered.map((r) =>
          [
            r.manifestNumber,
            r.status,
            r.tripType,
            r.customerName ?? r.umrahGroupName ?? r.cargoDescriptionAr ?? '',
            r.mutamerCount || (passengersByManifest.get(r.id)?.length ?? 0),
            r.groupNationality ?? '',
            r.hotelName ?? '',
            r.flightNumber ?? '',
            r.nusukPermitNumber ?? r.sealNumber ?? '',
            r.originCity,
            r.destinationCity,
            r.checkpointName ?? r.borderCrossing ?? '',
            r.driver.fullNameEn,
            r.driver.identityNumber,
            r.driver.mobileNumber,
            r.vehicle.plateNumberEn,
            r.operatingCardNumber ?? r.vehicle.operatingCardNumber ?? '',
            r.sha256Hash ?? '',
            r.createdAt.toISOString(),
          ]
            .map(escapeCsvCell)
            .join(',')
        ),
      ];

      return new NextResponse(lines.join('\n'), {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="ft-kashaf-umrah-manifests.csv"',
          'Cache-Control': 'no-store',
        },
      });
    }

    const enriched = filtered.map((row) => ({
      ...row,
      operatingCardNumber:
        row.operatingCardNumber ?? row.vehicle.operatingCardNumber ?? null,
      driverCardNumber:
        row.driverCardNumber ??
        row.driver.driverCardNumber ??
        row.driver.identityNumber ??
        null,
      passengers: passengersByManifest.get(row.id) ?? [],
    }));

    return NextResponse.json(
      { manifests: enriched },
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
      { error: 'Failed to load manifests' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const session = assertRole(getSessionFromRequest(request), ['ADMIN']);

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    const parsed = dispatchTripSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const now = new Date();
    const manifestNumber = generateKashafManifestNumber(now);

    const [[driverRec], [vehicleRec]] = await Promise.all([
      db
        .select({
          identityNumber: drivers.identityNumber,
          driverCardNumber: drivers.driverCardNumber,
          operatingCardNumber: drivers.operatingCardNumber,
        })
        .from(drivers)
        .where(eq(drivers.id, data.driverId))
        .limit(1),
      db
        .select({ operatingCardNumber: vehicles.operatingCardNumber })
        .from(vehicles)
        .where(eq(vehicles.id, data.vehicleId))
        .limit(1),
    ]);

    const matchedCorridor = UMRAH_STANDARD_CORRIDORS.find(
      (c) =>
        c.originCity.toLowerCase() === data.originCity.toLowerCase() &&
        c.destinationCity.toLowerCase() === data.destinationCity.toLowerCase()
    );

    const resolvedBorderCrossing =
      data.borderCrossing !== undefined
        ? data.borderCrossing
        : matchedCorridor?.borderCrossing ?? null;
    const resolvedTripType =
      data.tripType || matchedCorridor?.tripType || 'AIRPORT_PICKUP';
    const resolvedDriverCard =
      data.driverCardNumber ??
      driverRec?.driverCardNumber ??
      driverRec?.identityNumber ??
      null;
    const resolvedOperatingCard = sanitizeOperatingCardNumber(
      data.operatingCardNumber ?? driverRec?.operatingCardNumber ?? null,
      vehicleRec?.operatingCardNumber ?? null,
      resolvedDriverCard
    );

    const [created] = await db
      .insert(manifests)
      .values({
        manifestNumber,
        companyId: session.companyId,
        driverId: data.driverId,
        vehicleId: data.vehicleId,
        originCity: data.originCity,
        destinationCity: data.destinationCity,
        borderCrossing: resolvedBorderCrossing,
        tripType: resolvedTripType,
        operatingCardNumber: resolvedOperatingCard,
        driverCardNumber: resolvedDriverCard,
        umrahGroupName: data.customerName,
        customerName: data.customerName,
        mutamerCount: data.passengers.length,
        tripDate: data.tripDate || now.toISOString().slice(0, 10),
        tripTime: data.tripTime || now.toTimeString().slice(0, 5),
        notes: data.notes || null,
        manifestRequest: 'DISPATCHED',
        manifestStatus: 'DRAFT',
        inspectionChecklist: DEFAULT_INSPECTION_CHECKLIST,
        cargoDescriptionAr: data.customerName,
        cargoDescriptionEn: data.customerName,
        totalWeightKg: String(data.passengers.length),
        status: 'DRAFT',
      })
      .returning();

    if (created && data.passengers.length > 0) {
      await db.insert(manifestPassengers).values(
        data.passengers.slice(0, 45).map((p, idx) => ({
          manifestId: created.id,
          fullName: p.fullName,
          passportNo: p.passportNo,
          nationality: p.nationality,
          visaType: p.visaType || 'UMRAH',
          sortOrder: idx + 1,
        }))
      );
    }

    return NextResponse.json(
      { manifest: created, passengerCount: data.passengers.length },
      { status: 201 }
    );
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Failed to dispatch trip' },
      { status: 500 }
    );
  }
}
