import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db, drivers, manifests, vehicles } from '@/db';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole } from '@/lib/auth/rbac';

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
          licenseNumber: drivers.licenseNumber,
          licenseExpiryDate: drivers.licenseExpiryDate,
        },
        vehicle: {
          id: vehicles.id,
          plateNumberAr: vehicles.plateNumberAr,
          plateNumberEn: vehicles.plateNumberEn,
          plateType: vehicles.plateType,
          chassisNumber: vehicles.chassisNumber,
          sequenceNumber: vehicles.sequenceNumber,
        },
      })
      .from(manifests)
      .innerJoin(drivers, eq(manifests.driverId, drivers.id))
      .innerJoin(vehicles, eq(manifests.vehicleId, vehicles.id))
      .where(eq(manifests.companyId, session.companyId))
      .orderBy(desc(manifests.createdAt));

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
        const haystack = [
          row.manifestNumber,
          row.originCity,
          row.destinationCity,
          row.borderCrossing ?? '',
          row.driver.fullNameEn,
          row.driver.fullNameAr,
          row.vehicle.plateNumberEn,
          row.vehicle.plateNumberAr,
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
        'Umrah Group',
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
        'Plate (EN)',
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
            r.umrahGroupName ?? r.cargoDescriptionAr ?? '',
            r.mutamerCount,
            r.groupNationality ?? '',
            r.hotelName ?? '',
            r.flightNumber ?? '',
            r.nusukPermitNumber ?? r.sealNumber ?? '',
            r.originCity,
            r.destinationCity,
            r.checkpointName ?? r.borderCrossing ?? '',
            r.driver.fullNameEn,
            r.driver.identityNumber,
            r.vehicle.plateNumberEn,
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
        },
      });
    }

    return NextResponse.json({ manifests: filtered });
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
