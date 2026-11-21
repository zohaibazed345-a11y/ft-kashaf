import QRCode from 'qrcode';

export interface CanonicalManifestHashInput {
  manifestNumber: string;
  companyId: string;
  driverId: string;
  vehicleId: string;
  originCity: string;
  destinationCity: string;
  borderCrossing?: string | null;
  cargoDescriptionAr: string;
  totalWeightKg: string | number;
  sealNumber?: string | null;
  status: string;
}

/**
 * Computes a deterministic 64-character lowercase hex SHA-256 digest
 * using the standard Web Crypto API (supported in both Browser/Capacitor and Node 20+).
 */
export async function computeManifestSha256(
  manifestPayload: CanonicalManifestHashInput
): Promise<string> {
  const canonical = JSON.stringify({
    manifestNumber: manifestPayload.manifestNumber.trim(),
    companyId: manifestPayload.companyId.trim(),
    driverId: manifestPayload.driverId.trim(),
    vehicleId: manifestPayload.vehicleId.trim(),
    originCity: manifestPayload.originCity.trim(),
    destinationCity: manifestPayload.destinationCity.trim(),
    borderCrossing: manifestPayload.borderCrossing?.trim() ?? '',
    cargoDescriptionAr: manifestPayload.cargoDescriptionAr.trim(),
    totalWeightKg: Number(manifestPayload.totalWeightKg).toFixed(2),
    sealNumber: manifestPayload.sealNumber?.trim() ?? '',
    status: manifestPayload.status.trim(),
  });

  const data = new TextEncoder().encode(canonical);
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function buildVerificationUrl(
  sha256Hash: string,
  baseUrl?: string
): string {
  const resolvedBase = (
    baseUrl ??
    process.env.NEXT_PUBLIC_APP_URL ??
    'https://kashaf.ftinternational.sa'
  ).replace(/\/+$/, '');
  return `${resolvedBase}/api/v1/verify/${sha256Hash.toLowerCase()}`;
}

export async function generateQrDataUrl(
  verificationUrl: string
): Promise<string> {
  return QRCode.toDataURL(verificationUrl, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 256,
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });
}

export const generateVerificationQrDataUrl = generateQrDataUrl;
