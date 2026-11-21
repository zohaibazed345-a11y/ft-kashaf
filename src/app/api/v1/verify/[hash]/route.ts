import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, companies, drivers, manifests, vehicles } from '@/db';

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

export async function GET(
  _request: Request,
  context: { params: Promise<{ hash: string }> }
) {
  const { hash } = await context.params;
  const normalizedHash = hash.trim().toLowerCase();

  if (!SHA256_HEX_REGEX.test(normalizedHash)) {
    return NextResponse.json(
      {
        verified: false,
        error: 'Malformed SHA-256 hash. Expected a 64-character hex string.',
      },
      { status: 400 }
    );
  }

  try {
    const [row] = await db
      .select({
        manifestNumber: manifests.manifestNumber,
        status: manifests.status,
        originCity: manifests.originCity,
        destinationCity: manifests.destinationCity,
        borderCrossing: manifests.borderCrossing,
        totalWeightKg: manifests.totalWeightKg,
        sealNumber: manifests.sealNumber,
        sha256Hash: manifests.sha256Hash,
        createdAt: manifests.createdAt,
        company: {
          nameAr: companies.nameAr,
          nameEn: companies.nameEn,
          crNumber: companies.crNumber,
          tgaLicenseNumber: companies.tgaLicenseNumber,
        },
        driver: {
          fullNameAr: drivers.fullNameAr,
          fullNameEn: drivers.fullNameEn,
          identityType: drivers.identityType,
          identityNumber: drivers.identityNumber,
          nationality: drivers.nationality,
        },
        vehicle: {
          plateNumberAr: vehicles.plateNumberAr,
          plateNumberEn: vehicles.plateNumberEn,
          plateType: vehicles.plateType,
          sequenceNumber: vehicles.sequenceNumber,
        },
      })
      .from(manifests)
      .innerJoin(companies, eq(manifests.companyId, companies.id))
      .innerJoin(drivers, eq(manifests.driverId, drivers.id))
      .innerJoin(vehicles, eq(manifests.vehicleId, vehicles.id))
      .where(eq(manifests.sha256Hash, normalizedHash))
      .limit(1);

    if (!row) {
      return NextResponse.json(
        { verified: false, reason: 'NOT_FOUND' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      verified: true,
      manifest: row,
    });
  } catch {
    return NextResponse.json(
      { verified: false, error: 'Verification service unavailable' },
      { status: 500 }
    );
  }
}
