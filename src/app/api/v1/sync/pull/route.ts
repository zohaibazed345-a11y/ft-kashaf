import { NextResponse } from 'next/server';
import { and, asc, eq, gt, inArray } from 'drizzle-orm';
import {
  db,
  companies,
  drivers,
  manifests,
  manifestPassengers,
  vehicles,
} from '@/db';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole } from '@/lib/auth/rbac';

export async function GET(request: Request) {
  try {
    const session = assertRole(getSessionFromRequest(request), [
      'ADMIN',
      'DRIVER',
    ]);

    const url = new URL(request.url);
    const sinceParam =
      url.searchParams.get('since_timestamp') ??
      url.searchParams.get('sinceTimestamp');

    let sinceDate: Date | null = null;
    if (sinceParam) {
      const parsedMs = Number.isNaN(Number(sinceParam))
        ? Date.parse(sinceParam)
        : Number(sinceParam);
      if (!Number.isNaN(parsedMs) && parsedMs > 0) {
        sinceDate = new Date(parsedMs);
      }
    }

    const [companyRows, vehicleRows, driverRows, manifestRows] =
      await Promise.all([
        db
          .select()
          .from(companies)
          .where(eq(companies.id, session.companyId)),
        db
          .select()
          .from(vehicles)
          .where(eq(vehicles.companyId, session.companyId)),
        session.role === 'DRIVER' && session.driverId
          ? db
              .select()
              .from(drivers)
              .where(
                and(
                  eq(drivers.companyId, session.companyId),
                  eq(drivers.id, session.driverId)
                )
              )
          : db
              .select()
              .from(drivers)
              .where(eq(drivers.companyId, session.companyId)),
        session.role === 'DRIVER' && session.driverId
          ? sinceDate
            ? db
                .select()
                .from(manifests)
                .where(
                  and(
                    eq(manifests.companyId, session.companyId),
                    eq(manifests.driverId, session.driverId),
                    gt(manifests.updatedAt, sinceDate)
                  )
                )
            : db
                .select()
                .from(manifests)
                .where(
                  and(
                    eq(manifests.companyId, session.companyId),
                    eq(manifests.driverId, session.driverId)
                  )
                )
          : sinceDate
            ? db
                .select()
                .from(manifests)
                .where(
                  and(
                    eq(manifests.companyId, session.companyId),
                    gt(manifests.updatedAt, sinceDate)
                  )
                )
            : db
                .select()
                .from(manifests)
                .where(eq(manifests.companyId, session.companyId)),
      ]);

    const manifestIds = manifestRows.map((m) => m.id);
    const passengerRows =
      manifestIds.length > 0
        ? await db
            .select()
            .from(manifestPassengers)
            .where(inArray(manifestPassengers.manifestId, manifestIds))
            .orderBy(asc(manifestPassengers.sortOrder))
        : [];

    const passengersByManifest = new Map<string, typeof passengerRows>();
    for (const p of passengerRows) {
      const list = passengersByManifest.get(p.manifestId) ?? [];
      list.push(p);
      passengersByManifest.set(p.manifestId, list);
    }

    const manifestsWithPassengers = manifestRows.map((m) => ({
      ...m,
      passengers: passengersByManifest.get(m.id) ?? [],
    }));

    return NextResponse.json({
      ok: true,
      serverTimestamp: new Date().toISOString(),
      companies: companyRows,
      vehicles: vehicleRows,
      drivers: driverRows,
      manifests: manifestsWithPassengers,
    });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json({ error: 'Sync pull failed' }, { status: 500 });
  }
}
