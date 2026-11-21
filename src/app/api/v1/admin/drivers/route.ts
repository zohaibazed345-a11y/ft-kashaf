import { NextResponse } from 'next/server';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, appUsers, drivers, manifests, type IdentityType } from '@/db';
import { getSessionFromRequest, hashPassword } from '@/lib/auth/session';
import { AuthError, assertRole } from '@/lib/auth/rbac';
import { driverComplianceSchema } from '@/lib/compliance/schemas';
import { validateSaudiIdentity } from '@/lib/compliance/ksa-validators';

const createDriverRequestSchema = driverComplianceSchema.and(
  z.object({
    loginEmail: z.string().email().optional(),
    loginPassword: z.string().min(8).optional(),
  })
);

const patchDriverSchema = z.object({
  id: z.string().uuid(),
  fullNameAr: z.string().trim().min(2).optional(),
  fullNameEn: z.string().trim().min(2).optional(),
  identityType: z
    .enum(['NATIONAL_ID', 'IQAMA', 'BORDER_NUMBER', 'PASSPORT'])
    .optional(),
  identityNumber: z.string().trim().min(6).optional(),
  nationality: z.string().trim().min(2).optional(),
  mobileNumber: z.string().trim().min(9).optional(),
  licenseNumber: z.string().trim().min(4).optional(),
  licenseExpiryDate: z.string().trim().min(8).optional(),
  iqamaExpiryDate: z.string().trim().nullable().optional(),
});

function computeDaysRemaining(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const targetMs = Date.parse(dateStr);
  if (Number.isNaN(targetMs)) return null;
  return Math.ceil((targetMs - Date.now()) / (24 * 60 * 60 * 1000));
}

export async function GET(request: Request) {
  try {
    const session = assertRole(getSessionFromRequest(request), ['ADMIN']);

    const [driverRows, userRows] = await Promise.all([
      db
        .select()
        .from(drivers)
        .where(eq(drivers.companyId, session.companyId))
        .orderBy(asc(drivers.fullNameEn)),
      db
        .select({
          driverId: appUsers.driverId,
          email: appUsers.email,
          isActive: appUsers.isActive,
        })
        .from(appUsers)
        .where(eq(appUsers.companyId, session.companyId)),
    ]);

    const loginByDriverId = new Map(
      userRows
        .filter((u) => u.driverId !== null)
        .map((u) => [u.driverId as string, u])
    );

    const enriched = driverRows.map((d) => {
      const licDays = computeDaysRemaining(d.licenseExpiryDate);
      const iqamaDays = computeDaysRemaining(d.iqamaExpiryDate);
      const candidates = [licDays, iqamaDays].filter(
        (v): v is number => v !== null
      );
      const daysUntilEarliestExpiry =
        candidates.length > 0 ? Math.min(...candidates) : null;
      const isExpired =
        daysUntilEarliestExpiry !== null && daysUntilEarliestExpiry < 0;
      const expiringWithin30Days =
        daysUntilEarliestExpiry !== null &&
        daysUntilEarliestExpiry >= 0 &&
        daysUntilEarliestExpiry <= 30;
      const login = loginByDriverId.get(d.id) ?? null;

      return {
        ...d,
        loginEmail: login?.email ?? null,
        loginActive: login?.isActive ?? false,
        daysUntilEarliestExpiry,
        isExpired,
        expiringWithin30Days,
      };
    });

    return NextResponse.json({ drivers: enriched });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Failed to load drivers' },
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

    const parsed = createDriverRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const idCheck = validateSaudiIdentity(
      data.identityType,
      data.identityNumber,
      data.nationality
    );
    if (!idCheck.valid) {
      return NextResponse.json(
        { error: idCheck.errorKey ?? 'Invalid Saudi identity number' },
        { status: 400 }
      );
    }

    const [existing] = await db
      .select({ id: drivers.id })
      .from(drivers)
      .where(eq(drivers.identityNumber, idCheck.normalized))
      .limit(1);

    if (existing) {
      return NextResponse.json(
        { error: 'A driver with this identity number already exists.' },
        { status: 409 }
      );
    }

    const [created] = await db
      .insert(drivers)
      .values({
        companyId: session.companyId,
        fullNameAr: data.fullNameAr,
        fullNameEn: data.fullNameEn,
        identityType: data.identityType,
        identityNumber: idCheck.normalized,
        nationality: data.nationality,
        mobileNumber: data.mobileNumber,
        licenseNumber: data.licenseNumber,
        licenseExpiryDate: data.licenseExpiryDate,
        iqamaExpiryDate: data.iqamaExpiryDate || null,
      })
      .returning();

    if (created && data.loginEmail && data.loginPassword) {
      await db
        .insert(appUsers)
        .values({
          companyId: session.companyId,
          driverId: created.id,
          email: data.loginEmail.trim().toLowerCase(),
          mobileNumber: data.mobileNumber,
          role: 'DRIVER',
          passwordHash: hashPassword(data.loginPassword),
          isActive: true,
        })
        .onConflictDoNothing();
    }

    return NextResponse.json({ driver: created }, { status: 201 });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Failed to create driver' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const session = assertRole(getSessionFromRequest(request), ['ADMIN']);

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    const parsed = patchDriverSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { id, ...updates } = parsed.data;

    if (updates.identityType && updates.identityNumber) {
      const check = validateSaudiIdentity(
        updates.identityType as IdentityType,
        updates.identityNumber,
        updates.nationality
      );
      if (!check.valid) {
        return NextResponse.json(
          { error: check.errorKey ?? 'Invalid identity number' },
          { status: 400 }
        );
      }
      updates.identityNumber = check.normalized;
    }

    const [updated] = await db
      .update(drivers)
      .set({
        ...(updates.fullNameAr ? { fullNameAr: updates.fullNameAr } : {}),
        ...(updates.fullNameEn ? { fullNameEn: updates.fullNameEn } : {}),
        ...(updates.identityType ? { identityType: updates.identityType } : {}),
        ...(updates.identityNumber
          ? { identityNumber: updates.identityNumber }
          : {}),
        ...(updates.nationality ? { nationality: updates.nationality } : {}),
        ...(updates.mobileNumber ? { mobileNumber: updates.mobileNumber } : {}),
        ...(updates.licenseNumber ? { licenseNumber: updates.licenseNumber } : {}),
        ...(updates.licenseExpiryDate
          ? { licenseExpiryDate: updates.licenseExpiryDate }
          : {}),
        ...(updates.iqamaExpiryDate !== undefined
          ? { iqamaExpiryDate: updates.iqamaExpiryDate || null }
          : {}),
      })
      .where(
        and(eq(drivers.id, id), eq(drivers.companyId, session.companyId))
      )
      .returning();

    if (!updated) {
      return NextResponse.json({ error: 'Driver not found' }, { status: 404 });
    }

    return NextResponse.json({ driver: updated });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Failed to update driver' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const session = assertRole(getSessionFromRequest(request), ['ADMIN']);

    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    if (!id || !z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { error: 'Valid driver id query parameter is required' },
        { status: 400 }
      );
    }

    const [linkedManifest] = await db
      .select({ id: manifests.id })
      .from(manifests)
      .where(eq(manifests.driverId, id))
      .limit(1);

    if (linkedManifest) {
      return NextResponse.json(
        {
          error:
            'Cannot delete driver referenced by historical Kashaf manifests. Audit records must remain intact.',
        },
        { status: 409 }
      );
    }

    const [deleted] = await db
      .delete(drivers)
      .where(
        and(eq(drivers.id, id), eq(drivers.companyId, session.companyId))
      )
      .returning({ id: drivers.id });

    if (!deleted) {
      return NextResponse.json({ error: 'Driver not found' }, { status: 404 });
    }

    return NextResponse.json({ deleted: true, id: deleted.id });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Failed to delete driver' },
      { status: 500 }
    );
  }
}
