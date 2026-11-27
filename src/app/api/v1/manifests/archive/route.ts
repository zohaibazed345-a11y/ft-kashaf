import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, auditLogs, manifests } from '@/db';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole, canAccessDriverResource } from '@/lib/auth/rbac';
import {
  BlobConfigError,
  uploadManifestPdfToBlob,
} from '@/lib/storage/blob-archive';

const archiveRequestSchema = z.object({
  manifestId: z.string().uuid(),
  manifestNumber: z.string().min(5).max(50),
  driverId: z.string().uuid(),
  sha256Hash: z.string().regex(/^[a-f0-9]{64}$/i),
  pdfBase64: z.string().min(20),
  signatureDataUrl: z.string().optional().nullable(),
});

function decodeBase64Payload(input: string): Uint8Array {
  const raw = input.includes(',') ? input.split(',')[1] ?? '' : input;
  return new Uint8Array(Buffer.from(raw, 'base64'));
}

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

    const parsed = archiveRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const body = parsed.data;
    if (!canAccessDriverResource(session, body.driverId)) {
      return NextResponse.json(
        { error: 'Forbidden: cannot archive manifest for another driver' },
        { status: 403 }
      );
    }

    const pdfBytes = decodeBase64Payload(body.pdfBase64);
    const signaturePngBytes = body.signatureDataUrl
      ? decodeBase64Payload(body.signatureDataUrl)
      : undefined;

    const { pdfBlobUrl, signatureBlobUrl } = await uploadManifestPdfToBlob({
      manifestNumber: body.manifestNumber,
      sha256Hash: body.sha256Hash,
      pdfBytes,
      signaturePngBytes,
    });

    const now = new Date();
    await db
      .update(manifests)
      .set({
        pdfBlobUrl,
        manifestUrl: pdfBlobUrl,
        signatureBlobUrl,
        sha256Hash: body.sha256Hash.toLowerCase(),
        status: 'ISSUED',
        manifestStatus: 'ISSUED',
        updatedAt: now,
      })
      .where(eq(manifests.id, body.manifestId));

    await db.insert(auditLogs).values({
      manifestId: body.manifestId,
      actorId: session.userId,
      action: 'SIGNED',
      timestamp: now,
    });

    return NextResponse.json({
      ok: true,
      manifestId: body.manifestId,
      pdfBlobUrl,
      signatureBlobUrl,
      archivedAt: now.toISOString(),
    });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    if (err instanceof BlobConfigError) {
      return NextResponse.json(
        { error: err.message },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: 'Failed to archive Kashaf PDF' },
      { status: 500 }
    );
  }
}
