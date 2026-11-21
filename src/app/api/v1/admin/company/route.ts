import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, companies } from '@/db';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole } from '@/lib/auth/rbac';
import { validateSaudiCrNumber } from '@/lib/compliance/ksa-plates';

const patchCompanySchema = z.object({
  nameAr: z.string().trim().min(2),
  nameEn: z.string().trim().min(2),
  crNumber: z
    .string()
    .trim()
    .refine((v) => validateSaudiCrNumber(v), {
      message: 'Invalid Saudi Commercial Registration (CR) number',
    }),
  tgaLicenseNumber: z.string().trim().min(3).max(50),
});

export async function GET(request: Request) {
  try {
    const session = assertRole(getSessionFromRequest(request), ['ADMIN']);

    const [company] = await db
      .select()
      .from(companies)
      .where(eq(companies.id, session.companyId))
      .limit(1);

    if (!company) {
      return NextResponse.json({ error: 'Company not found' }, { status: 404 });
    }

    return NextResponse.json({ company });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Failed to load company settings' },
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

    const parsed = patchCompanySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const [updated] = await db
      .update(companies)
      .set({
        nameAr: parsed.data.nameAr,
        nameEn: parsed.data.nameEn,
        crNumber: parsed.data.crNumber,
        tgaLicenseNumber: parsed.data.tgaLicenseNumber,
      })
      .where(eq(companies.id, session.companyId))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: 'Company not found' }, { status: 404 });
    }

    return NextResponse.json({ company: updated });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Failed to update company settings' },
      { status: 500 }
    );
  }
}
