import { PDFDocument, PageSizes, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {
  buildVerificationUrl,
  computeManifestSha256,
  generateQrDataUrl,
} from './qr-hash';

export interface KashafPdfInput {
  manifestNumber: string;
  status: string;
  issuedAt?: string;
  company: {
    id: string;
    nameAr: string;
    nameEn: string;
    crNumber: string;
    tgaLicenseNumber: string;
  };
  driver: {
    id: string;
    fullNameAr: string;
    fullNameEn: string;
    identityType: string;
    identityNumber: string;
    nationality: string;
    licenseNumber: string;
    licenseExpiryDate: string;
  };
  vehicle: {
    id: string;
    plateNumberAr: string;
    plateNumberEn: string;
    plateType: string;
    chassisNumber: string;
    sequenceNumber: string;
  };
  route: {
    originCity: string;
    destinationCity: string;
    borderCrossing?: string | null;
  };
  cargo: {
    descriptionAr: string;
    descriptionEn?: string | null;
    totalWeightKg: number | string;
    sealNumber?: string | null;
  };
  signatureDataUrl?: string | null;
  gps?: {
    latitude: number;
    longitude: number;
    recordedAt?: string | number;
  } | null;
  arabicFontBytes?: Uint8Array;
  baseUrl?: string;
}

export interface KashafPdfResult {
  pdfBytes: Uint8Array;
  pdfBlob: Blob;
  sha256Hash: string;
  verificationUrl: string;
  qrDataUrl: string;
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] ?? '' : dataUrl;
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function sanitizeForStandardFont(text: string, hasUnicodeFont: boolean): string {
  if (hasUnicodeFont) return text;
  // Standard Helvetica only supports WinAnsi (0x20-0x7E) reliably
  return text.replace(/[^\x20-\x7E]/g, '').trim() || '-';
}

export async function generateKashafPdfBytes(
  input: KashafPdfInput
): Promise<{
  pdfBytes: Uint8Array;
  sha256Hash: string;
  verificationUrl: string;
  qrDataUrl: string;
}> {
  const sha256Hash = await computeManifestSha256({
    manifestNumber: input.manifestNumber,
    companyId: input.company.id,
    driverId: input.driver.id,
    vehicleId: input.vehicle.id,
    originCity: input.route.originCity,
    destinationCity: input.route.destinationCity,
    borderCrossing: input.route.borderCrossing,
    cargoDescriptionAr: input.cargo.descriptionAr,
    totalWeightKg: input.cargo.totalWeightKg,
    sealNumber: input.cargo.sealNumber,
    status: input.status,
  });

  const verificationUrl = buildVerificationUrl(sha256Hash, input.baseUrl);
  const qrDataUrl = await generateQrDataUrl(verificationUrl);

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`FT Kashaf Umrah Manifest ${input.manifestNumber}`);
  pdfDoc.setAuthor(input.company.nameEn);
  pdfDoc.setSubject('Saudi TGA & Nusuk Umrah Transport Manifest (Kashaf)');

  let regularFont: PDFFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont: PDFFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  let hasUnicodeFont = false;

  if (input.arabicFontBytes && input.arabicFontBytes.length > 0) {
    pdfDoc.registerFontkit(fontkit);
    regularFont = await pdfDoc.embedFont(input.arabicFontBytes);
    hasUnicodeFont = true;
  }

  const page = pdfDoc.addPage(PageSizes.A4); // 595.28 x 841.89 pt
  const { width, height } = page.getSize();
  const margin = 40;
  const contentWidth = width - margin * 2;

  const saudiGreen = rgb(0, 0.424, 0.208); // #006C35
  const deepSlate = rgb(0.059, 0.09, 0.165); // #0F172A
  const mutedGray = rgb(0.35, 0.4, 0.48);
  const borderGray = rgb(0.82, 0.85, 0.89);
  const lightBg = rgb(0.96, 0.98, 0.97);

  // Header Banner
  const headerHeight = 82;
  page.drawRectangle({
    x: 0,
    y: height - headerHeight,
    width,
    height: headerHeight,
    color: saudiGreen,
  });

  page.drawText('FT INTERNATIONAL SERVICES — TRANSPORT MANIFEST (KASHAF)', {
    x: margin,
    y: height - 32,
    size: 13,
    font: boldFont,
    color: rgb(1, 1, 1),
  });

  page.drawText(
    `Company: ${sanitizeForStandardFont(input.company.nameEn, hasUnicodeFont)} | CR (Sajil): ${input.company.crNumber} | TGA License: ${input.company.tgaLicenseNumber}`,
    {
      x: margin,
      y: height - 52,
      size: 9,
      font: regularFont,
      color: rgb(0.92, 0.97, 0.94),
    }
  );

  const issuedAt = input.issuedAt ?? new Date().toISOString();
  page.drawText(`Issued (UTC): ${issuedAt}`, {
    x: margin,
    y: height - 68,
    size: 8.5,
    font: regularFont,
    color: rgb(0.92, 0.97, 0.94),
  });

  let cursorY = height - headerHeight - 24;

  const drawSectionHeader = (title: string) => {
    page.drawRectangle({
      x: margin,
      y: cursorY - 22,
      width: contentWidth,
      height: 22,
      color: lightBg,
      borderColor: borderGray,
      borderWidth: 1,
    });
    page.drawText(title, {
      x: margin + 10,
      y: cursorY - 15,
      size: 10,
      font: boldFont,
      color: saudiGreen,
    });
    cursorY -= 34;
  };

  const drawRow = (label: string, value: string, xOffset = 0) => {
    page.drawText(`${label}:`, {
      x: margin + 10 + xOffset,
      y: cursorY,
      size: 9,
      font: boldFont,
      color: mutedGray,
    });
    page.drawText(sanitizeForStandardFont(value, hasUnicodeFont), {
      x: margin + 135 + xOffset,
      y: cursorY,
      size: 9.5,
      font: regularFont,
      color: deepSlate,
    });
  };

  // Section 1: Umrah Manifest & Route Metadata
  drawSectionHeader('1. UMRAH MANIFEST & ROUTE METADATA');
  drawRow('Manifest Serial', input.manifestNumber);
  drawRow('Status', input.status, 270);
  cursorY -= 18;
  drawRow('Pickup Hub', input.route.originCity);
  drawRow('Drop-off Hub', input.route.destinationCity, 270);
  cursorY -= 18;
  drawRow('Checkpoint / Miqat', input.route.borderCrossing || 'Direct Transfer');
  drawRow('Mutamer Count', `${input.cargo.totalWeightKg} Mutamers`, 270);
  cursorY -= 18;
  drawRow('Nusuk Permit No.', input.cargo.sealNumber || 'N/A');
  cursorY -= 18;
  drawRow(
    'Umrah Group / Hotel',
    input.cargo.descriptionEn || input.cargo.descriptionAr
  );
  cursorY -= 26;

  // Section 2: Driver Identity & Credentials
  drawSectionHeader('2. DRIVER IDENTITY & CREDENTIALS');
  drawRow('Driver Name (EN)', input.driver.fullNameEn);
  cursorY -= 18;
  if (hasUnicodeFont) {
    drawRow('Driver Name (AR)', input.driver.fullNameAr);
    cursorY -= 18;
  }
  drawRow('Identity Type', input.driver.identityType);
  drawRow('Identity Number', input.driver.identityNumber, 270);
  cursorY -= 18;
  drawRow('Nationality', input.driver.nationality);
  drawRow('License Number', input.driver.licenseNumber, 270);
  cursorY -= 18;
  drawRow('License Expiry', input.driver.licenseExpiryDate);
  cursorY -= 26;

  // Section 3: Dual-Language Vehicle Registration
  drawSectionHeader('3. VEHICLE & DUAL-LANGUAGE SAUDI PLATE');
  drawRow('Plate (English)', input.vehicle.plateNumberEn);
  drawRow('Plate Type', input.vehicle.plateType, 270);
  cursorY -= 18;
  if (hasUnicodeFont) {
    drawRow('Plate (Arabic)', input.vehicle.plateNumberAr);
    cursorY -= 18;
  }
  drawRow('Chassis (VIN)', input.vehicle.chassisNumber);
  drawRow('Sequence No.', input.vehicle.sequenceNumber, 270);
  cursorY -= 30;

  // Section 4: Legal Sign-Off, GPS Stamp & Tamper-Evident QR
  drawSectionHeader('4. LEGAL SIGN-OFF & CHECKPOINT VERIFICATION');

  const qrSize = 115;
  const qrX = width - margin - qrSize;
  const qrY = 58;

  // Embed QR Code PNG
  const qrPngBytes = dataUrlToUint8Array(qrDataUrl);
  const qrImage = await pdfDoc.embedPng(qrPngBytes);
  page.drawImage(qrImage, {
    x: qrX,
    y: qrY,
    width: qrSize,
    height: qrSize,
  });

  page.drawText('Scan at TGA / MOI Checkpoint', {
    x: qrX - 6,
    y: qrY - 12,
    size: 8,
    font: boldFont,
    color: saudiGreen,
  });

  // Optional Driver Signature Image
  if (input.signatureDataUrl) {
    try {
      const sigBytes = dataUrlToUint8Array(input.signatureDataUrl);
      const sigImage = await pdfDoc.embedPng(sigBytes);
      page.drawRectangle({
        x: margin + 10,
        y: qrY + 35,
        width: 210,
        height: 65,
        borderColor: borderGray,
        borderWidth: 1,
      });
      page.drawImage(sigImage, {
        x: margin + 15,
        y: qrY + 40,
        width: 200,
        height: 55,
      });
      page.drawText('Driver Digital Signature', {
        x: margin + 10,
        y: qrY + 22,
        size: 8,
        font: boldFont,
        color: mutedGray,
      });
    } catch {
      // Ignore malformed signature image bytes safely
    }
  } else {
    page.drawText('Driver Signature: [Pending / On File]', {
      x: margin + 10,
      y: qrY + 60,
      size: 9,
      font: regularFont,
      color: mutedGray,
    });
  }

  // GPS Coordinates & SHA-256 Digest Footer
  if (input.gps) {
    page.drawText(
      `GPS Stamp: ${input.gps.latitude.toFixed(6)}, ${input.gps.longitude.toFixed(6)}`,
      {
        x: margin + 10,
        y: qrY + 6,
        size: 8.5,
        font: regularFont,
        color: deepSlate,
      }
    );
  }

  page.drawText(`SHA-256: ${sha256Hash}`, {
    x: margin,
    y: 30,
    size: 7.5,
    font: regularFont,
    color: mutedGray,
  });

  const pdfBytes = await pdfDoc.save();
  return { pdfBytes, sha256Hash, verificationUrl, qrDataUrl };
}

export async function generateKashafPdfBlob(
  input: KashafPdfInput
): Promise<KashafPdfResult> {
  const { pdfBytes, sha256Hash, verificationUrl, qrDataUrl } =
    await generateKashafPdfBytes(input);

  const safeBytes = new Uint8Array(pdfBytes);
  const pdfBlob = new Blob([safeBytes], { type: 'application/pdf' });

  return {
    pdfBytes,
    pdfBlob,
    sha256Hash,
    verificationUrl,
    qrDataUrl,
  };
}
