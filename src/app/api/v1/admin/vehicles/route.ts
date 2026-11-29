import { NextResponse } from 'next/server';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, manifests, vehicles } from '@/db';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole } from '@/lib/auth/rbac';
import { vehicleComplianceSchema } from '@/lib/compliance/schemas';

const createVehicleSchema = z.intersection(
  vehicleComplianceSchema,
  z.object({
    vehicleModel: z.string().trim().max(100).nullable().optional(),
    modelYear: z.coerce.number().int().min(1990).max(2040).nullable().optional(),
    vehicleColor: z.string().trim().max(60).nullable().optional(),
    operatingCardNumber: z.string().trim().max(80).nullable().optional(),
    operatingCardIssueDate: z.string().trim().max(20).nullable().optional(),
    operatingCardExpiryDate: z.string().trim().max(20).nullable().optional(),
  })
);

const patchVehicleSchema = z.object({
  id: z.string().uuid(),
  plateNumberAr: z.string().trim().min(3).optional(),
  plateNumberEn: z.string().trim().min(3).optional(),
  plateType: z.string().trim().min(2).optional(),
  vehicleType: z.enum(['BUS_49', 'COASTER_28', 'H1_VAN', 'GMC_VIP']).optional(),
  vehicleModel: z.string().trim().max(100).nullable().optional(),
  modelYear: z.coerce.number().int().min(1990).max(2040).nullable().optional(),
  vehicleColor: z.string().trim().max(60).nullable().optional(),
  operatingCardNumber: z.string().trim().max(80).nullable().optional(),
  operatingCardIssueDate: z.string().trim().max(20).nullable().optional(),
  operatingCardExpiryDate: z.string().trim().max(20).nullable().optional(),
  seatCapacity: z.coerce.number().int().min(4).max(70).optional(),
  chassisNumber: z.string().trim().length(17).optional(),
  sequenceNumber: z.string().trim().min(7).max(12).optional(),
  status: z.enum(['ACTIVE', 'MAINTENANCE', 'INACTIVE']).optional(),
});

export async function GET(request: Request) {
  try {
    const session = assertRole(getSessionFromRequest(request), ['ADMIN']);

    const rows = await db
      .select()
      .from(vehicles)
      .where(eq(vehicles.companyId, session.companyId))
      .orderBy(asc(vehicles.status), asc(vehicles.plateNumberEn));

    return NextResponse.json({ vehicles: rows });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Failed to load fleet vehicles' },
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

    const parsed = createVehicleSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const normalizedVin = data.chassisNumber.trim().toUpperCase();

    const [existing] = await db
      .select({ id: vehicles.id })
      .from(vehicles)
      .where(eq(vehicles.chassisNumber, normalizedVin))
      .limit(1);

    if (existing) {
      return NextResponse.json(
        { error: 'A vehicle with this chassis number (VIN) already exists.' },
        { status: 409 }
      );
    }

    const [created] = await db
      .insert(vehicles)
      .values({
        companyId: session.companyId,
        plateNumberAr: data.plateNumberAr.trim(),
        plateNumberEn: data.plateNumberEn.trim().toUpperCase(),
        plateType: data.plateType,
        vehicleType: data.vehicleType,
        vehicleModel: data.vehicleModel ?? null,
        modelYear: data.modelYear ?? null,
        vehicleColor: data.vehicleColor ?? null,
        operatingCardNumber: data.operatingCardNumber ?? null,
        operatingCardIssueDate: data.operatingCardIssueDate || null,
        operatingCardExpiryDate: data.operatingCardExpiryDate || null,
        seatCapacity: data.seatCapacity,
        chassisNumber: normalizedVin,
        sequenceNumber: data.sequenceNumber.trim(),
        status: data.status,
      })
      .returning();

    return NextResponse.json({ vehicle: created }, { status: 201 });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Failed to create vehicle' },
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

    const parsed = patchVehicleSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { id, ...updates } = parsed.data;

    const [updated] = await db
      .update(vehicles)
      .set({
        ...(updates.plateNumberAr ? { plateNumberAr: updates.plateNumberAr } : {}),
        ...(updates.plateNumberEn
          ? { plateNumberEn: updates.plateNumberEn.toUpperCase() }
          : {}),
        ...(updates.plateType ? { plateType: updates.plateType } : {}),
        ...(updates.vehicleType ? { vehicleType: updates.vehicleType } : {}),
        ...(updates.vehicleModel !== undefined
          ? { vehicleModel: updates.vehicleModel || null }
          : {}),
        ...(updates.modelYear !== undefined
          ? { modelYear: updates.modelYear ?? null }
          : {}),
        ...(updates.vehicleColor !== undefined
          ? { vehicleColor: updates.vehicleColor || null }
          : {}),
        ...(updates.operatingCardNumber !== undefined
          ? { operatingCardNumber: updates.operatingCardNumber || null }
          : {}),
        ...(updates.operatingCardIssueDate !== undefined
          ? { operatingCardIssueDate: updates.operatingCardIssueDate || null }
          : {}),
        ...(updates.operatingCardExpiryDate !== undefined
          ? { operatingCardExpiryDate: updates.operatingCardExpiryDate || null }
          : {}),
        ...(updates.seatCapacity ? { seatCapacity: updates.seatCapacity } : {}),
        ...(updates.chassisNumber
          ? { chassisNumber: updates.chassisNumber.toUpperCase() }
          : {}),
        ...(updates.sequenceNumber ? { sequenceNumber: updates.sequenceNumber } : {}),
        ...(updates.status ? { status: updates.status } : {}),
      })
      .where(
        and(eq(vehicles.id, id), eq(vehicles.companyId, session.companyId))
      )
      .returning();

    if (!updated) {
      return NextResponse.json({ error: 'Vehicle not found' }, { status: 404 });
    }

    return NextResponse.json({ vehicle: updated });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Failed to update vehicle' },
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
        { error: 'Valid vehicle id query parameter is required' },
        { status: 400 }
      );
    }

    const [target] = await db
      .select({ id: vehicles.id })
      .from(vehicles)
      .where(
        and(eq(vehicles.id, id), eq(vehicles.companyId, session.companyId))
      )
      .limit(1);

    if (!target) {
      return NextResponse.json({ error: 'Vehicle not found' }, { status: 404 });
    }

    const [linkedManifest] = await db
      .select({ id: manifests.id })
      .from(manifests)
      .where(eq(manifests.vehicleId, id))
      .limit(1);

    if (linkedManifest) {
      const [retired] = await db
        .update(vehicles)
        .set({ status: 'INACTIVE' })
        .where(eq(vehicles.id, id))
        .returning();

      return NextResponse.json({
        deleted: false,
        retired: true,
        vehicle: retired,
      });
    }

    await db.delete(vehicles).where(eq(vehicles.id, id));
    return NextResponse.json({ deleted: true, retired: false, id });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Failed to delete vehicle' },
      { status: 500 }
    );
  }
}
