import { put } from '@vercel/blob';

export class BlobConfigError extends Error {
  constructor(
    message = 'BLOB_READ_WRITE_TOKEN is not configured in the environment.'
  ) {
    super(message);
    this.name = 'BlobConfigError';
  }
}

export interface UploadManifestPdfParams {
  manifestNumber: string;
  sha256Hash: string;
  pdfBytes: Uint8Array;
  signaturePngBytes?: Uint8Array;
}

export interface UploadManifestPdfResult {
  pdfBlobUrl: string;
  signatureBlobUrl: string | null;
}

export async function uploadManifestPdfToBlob(
  params: UploadManifestPdfParams
): Promise<UploadManifestPdfResult> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    throw new BlobConfigError();
  }

  const safeManifestNo = params.manifestNumber.replace(/[^A-Za-z0-9-_]/g, '');
  const safeHash = params.sha256Hash.toLowerCase().replace(/[^a-f0-9]/g, '');

  const pdfPath = `manifests/${safeManifestNo}/${safeHash}.pdf`;
  const pdfResult = await put(pdfPath, Buffer.from(params.pdfBytes), {
    access: 'public',
    contentType: 'application/pdf',
    addRandomSuffix: false,
  });

  let signatureBlobUrl: string | null = null;
  if (params.signaturePngBytes && params.signaturePngBytes.length > 0) {
    const sigPath = `manifests/${safeManifestNo}/signature.png`;
    const sigResult = await put(
      sigPath,
      Buffer.from(params.signaturePngBytes),
      {
        access: 'public',
        contentType: 'image/png',
        addRandomSuffix: false,
      }
    );
    signatureBlobUrl = sigResult.url;
  }

  return {
    pdfBlobUrl: pdfResult.url,
    signatureBlobUrl,
  };
}
