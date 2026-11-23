import { NextResponse } from 'next/server';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, companies } from '@/db';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole } from '@/lib/auth/rbac';

const companyUpsertSchema = z.object({
  id: z.string().uuid().optional(),
  nameEn: z.string().trim().min(2).max(255),
  nameAr: z.string().trim().min(2).max(255),
  crNumber: z.string().trim().min(4).max(20),
  tgaLicenseNumber: z.string().trim().min(3).max(50),
  logoUrl: z.string().max(400000).nullable().optional(),
  officeAddress: z.string().max(400).nullable().optional(),
});

export async function GET(request: Request) {
  try {
    assertRole(getSessionFromRequest(request), ['ADMIN']);
    const rows = await db
      .select()
      .from(companies)
      .orderBy(asc(companies.createdAt));
    return NextResponse.json({ ok: true, companies: rows });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: 'Unable to load companies' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    assertRole(getSessionFromRequest(request), ['ADMIN']);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = companyUpsertSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  try {
    if (data.id) {
      const [updated] = await db
        .update(companies)
        .set({
          nameEn: data.nameEn,
          nameAr: data.nameAr,
          crNumber: data.crNumber,
          tgaLicenseNumber: data.tgaLicenseNumber,
          logoUrl: data.logoUrl ?? null,
          officeAddress: data.officeAddress ?? null,
        })
        .where(eq(companies.id, data.id))
        .returning();
      return NextResponse.json({ ok: true, company: updated });
    }

    const [created] = await db
      .insert(companies)
      .values({
        nameEn: data.nameEn,
        nameAr: data.nameAr,
        crNumber: data.crNumber,
        tgaLicenseNumber: data.tgaLicenseNumber,
        logoUrl: data.logoUrl ?? null,
        officeAddress: data.officeAddress ?? null,
      })
      .returning();

    return NextResponse.json({ ok: true, company: created }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: 'Failed to save company (CR or TGA number may already exist)' },
      { status: 409 }
    );
  }
}
