import {
  PDFDocument,
  PageSizes,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {
  DEFAULT_INSPECTION_CHECKLIST,
  type InspectionChecklist,
} from '@/db/schema';
import {
  buildVerificationUrl,
  computeManifestSha256,
  generateQrDataUrl,
} from './qr-hash';

export interface KashafPdfPassenger {
  fullName: string;
  passportNo: string;
  nationality: string;
  visaType: string;
}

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
    mobileNumber?: string | null;
    driverCardNumber?: string | null;
  };
  vehicle: {
    id: string;
    plateNumberAr: string;
    plateNumberEn: string;
    plateType: string;
    vehicleModel?: string | null;
    operatingCardNumber?: string | null;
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
  trip?: {
    tripDate?: string | null;
    tripTime?: string | null;
    customerName?: string | null;
    notes?: string | null;
  };
  passengers?: KashafPdfPassenger[];
  inspectionChecklist?: InspectionChecklist | null;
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

const INSPECTION_LABELS: Array<{
  key: keyof InspectionChecklist;
  en: string;
  ar: string;
}> = [
  { key: 'inspFuelGauge', en: 'Fuel Gauge', ar: 'مؤشر الوقود' },
  { key: 'inspTempGauge', en: 'Temperature Gauge', ar: 'مؤشر الحرارة' },
  { key: 'inspOilPressure', en: 'Oil Pressure', ar: 'ضغط الزيت' },
  { key: 'inspEngineLight', en: 'Engine Check Light', ar: 'لمبة المحرك' },
  { key: 'inspAbsLight', en: 'ABS Warning Light', ar: 'لمبة ABS' },
  { key: 'inspWarningLights', en: 'Dashboard Warning Lights', ar: 'لمبات التحذير' },
  { key: 'inspTires', en: 'Tires & Air Pressure', ar: 'الإطارات والضغط' },
  { key: 'inspHeadlights', en: 'Headlights & High Beam', ar: 'الأنوار الأمامية' },
  { key: 'inspSignals', en: 'Turn Signals & Brake Lights', ar: 'إشارات الانعطاف' },
  { key: 'inspGlassMirrors', en: 'Windshield, Glass & Mirrors', ar: 'الزجاج والمرايا' },
  { key: 'inspNoLeaks', en: 'No Oil / Coolant Leaks', ar: 'عدم وجود تسريبات' },
  { key: 'inspFireExtinguisher', en: 'Fire Extinguisher', ar: 'طفاية الحريق' },
  { key: 'inspWarningTriangle', en: 'Reflective Warning Triangle', ar: 'مثلث التحذير' },
  { key: 'inspFirstAid', en: 'First Aid Kit', ar: 'حقيبة الإسعافات' },
  { key: 'inspHammer', en: 'Emergency Escape Hammer', ar: 'مطرقة الطوارئ' },
  { key: 'inspSeatbelts', en: 'All Passenger Seatbelts', ar: 'أحزمة الأمان' },
];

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

function sanitizeText(text: string | null | undefined, hasUnicodeFont: boolean): string {
  const raw = (text ?? '')
    .toString()
    .replace(/[\u0000-\u001F\u007F-\u009F\uFFFD]/g, '')
    .replace(/[—–]/g, '-')
    .replace(/[•]/g, '|')
    .trim();
  if (!raw) return '-';
  if (hasUnicodeFont) return raw;
  return raw.replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim() || '-';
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
  pdfDoc.setSubject('FT International Services — 4-Page Umrah Journey Manifest');

  let regularFont: PDFFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont: PDFFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  let hasUnicodeFont = false;

  if (input.arabicFontBytes && input.arabicFontBytes.length > 0) {
    pdfDoc.registerFontkit(fontkit);
    regularFont = await pdfDoc.embedFont(input.arabicFontBytes);
    hasUnicodeFont = true;
  }

  const qrPngBytes = dataUrlToUint8Array(qrDataUrl);
  const qrImage: PDFImage = await pdfDoc.embedPng(qrPngBytes);

  let signatureImage: PDFImage | null = null;
  if (input.signatureDataUrl) {
    try {
      const sigBytes = dataUrlToUint8Array(input.signatureDataUrl);
      signatureImage = await pdfDoc.embedPng(sigBytes);
    } catch {
      signatureImage = null;
    }
  }

  const saudiGreen = rgb(0, 0.424, 0.208); // #006C35
  const deepSlate = rgb(0.059, 0.09, 0.165); // #0F172A
  const mutedGray = rgb(0.35, 0.4, 0.48);
  const borderGray = rgb(0.82, 0.85, 0.89);
  const lightBg = rgb(0.95, 0.98, 0.96);
  const dangerRed = rgb(0.75, 0.12, 0.12);

  const margin = 36;
  const issuedAt = input.issuedAt ?? new Date().toISOString();
  const tripDate = input.trip?.tripDate || issuedAt.slice(0, 10);
  const tripTime = input.trip?.tripTime || issuedAt.slice(11, 16);
  const customerName =
    input.trip?.customerName ||
    input.cargo.descriptionEn ||
    input.cargo.descriptionAr ||
    'Umrah Group';
  const passengers = (input.passengers ?? []).slice(0, 45);
  const checklist: InspectionChecklist = {
    ...DEFAULT_INSPECTION_CHECKLIST,
    ...(input.inspectionChecklist ?? {}),
  };

  const drawPageChrome = (
    page: PDFPage,
    pageNum: number,
    titleEn: string,
    titleAr: string
  ): number => {
    const { width, height } = page.getSize();
    const headerHeight = 72;

    // Top Header Banner
    page.drawRectangle({
      x: 0,
      y: height - headerHeight,
      width,
      height: headerHeight,
      color: saudiGreen,
    });

    page.drawText('FT INTERNATIONAL SERVICES — UMRAH TRANSPORT', {
      x: margin,
      y: height - 26,
      size: 12,
      font: boldFont,
      color: rgb(1, 1, 1),
    });

    const subtitle = hasUnicodeFont
      ? `${titleEn} | ${titleAr}`
      : titleEn;
    page.drawText(sanitizeText(subtitle, hasUnicodeFont), {
      x: margin,
      y: height - 44,
      size: 10,
      font: hasUnicodeFont ? regularFont : boldFont,
      color: rgb(0.9, 0.98, 0.92),
    });

    page.drawText(
      `Manifest: ${input.manifestNumber} | Date: ${tripDate} ${tripTime} | CR: ${input.company.crNumber} | TGA: ${input.company.tgaLicenseNumber}`,
      {
        x: margin,
        y: height - 60,
        size: 8,
        font: regularFont,
        color: rgb(0.92, 0.97, 0.94),
      }
    );

    // Compact QR in Top-Right of Header
    page.drawImage(qrImage, {
      x: width - margin - 54,
      y: height - 63,
      width: 54,
      height: 54,
    });

    // Footer Bar
    page.drawLine({
      start: { x: margin, y: 42 },
      end: { x: width - margin, y: 42 },
      thickness: 0.75,
      color: borderGray,
    });

    page.drawText(
      `FT International Services | SHA-256: ${sha256Hash.slice(0, 28)}... | Page ${pageNum} of 4`,
      {
        x: margin,
        y: 26,
        size: 7.5,
        font: regularFont,
        color: mutedGray,
      }
    );

    return height - headerHeight - 20;
  };

  const drawSectionBox = (
    page: PDFPage,
    y: number,
    title: string
  ): number => {
    const contentWidth = page.getSize().width - margin * 2;
    page.drawRectangle({
      x: margin,
      y: y - 20,
      width: contentWidth,
      height: 20,
      color: lightBg,
      borderColor: borderGray,
      borderWidth: 1,
    });
    page.drawText(sanitizeText(title, hasUnicodeFont), {
      x: margin + 8,
      y: y - 14,
      size: 9.5,
      font: boldFont,
      color: saudiGreen,
    });
    return y - 32;
  };

  const drawField = (
    page: PDFPage,
    y: number,
    label: string,
    value: string | null | undefined,
    xOffset = 0
  ) => {
    page.drawText(`${label}:`, {
      x: margin + 8 + xOffset,
      y,
      size: 8.5,
      font: boldFont,
      color: mutedGray,
    });
    page.drawText(sanitizeText(value, hasUnicodeFont), {
      x: margin + 125 + xOffset,
      y,
      size: 9,
      font: regularFont,
      color: deepSlate,
    });
  };

  // =========================================================================
  // PAGE 1 — ROAD TRANSPORT CONTRACT (PDF 01)
  // =========================================================================
  const page1 = pdfDoc.addPage(PageSizes.A4);
  let y1 = drawPageChrome(
    page1,
    1,
    'PDF 01 — ROAD TRANSPORT CONTRACT',
    'عقد نقل على الطرق البرية'
  );

  y1 = drawSectionBox(page1, y1, '1. LICENSED CARRIER / OPERATOR DETAILS');
  drawField(page1, y1, 'Company Name', input.company.nameEn);
  y1 -= 18;
  drawField(page1, y1, 'Commercial Reg (CR)', input.company.crNumber);
  drawField(page1, y1, 'TGA License No.', input.company.tgaLicenseNumber, 260);
  y1 -= 26;

  y1 = drawSectionBox(page1, y1, '2. CONTRACTED UMRAH JOURNEY DETAILS');
  drawField(page1, y1, 'Customer / Group', customerName);
  y1 -= 18;
  drawField(page1, y1, 'Origin Hub', input.route.originCity);
  drawField(page1, y1, 'Destination Hub', input.route.destinationCity, 260);
  y1 -= 18;
  drawField(page1, y1, 'Trip Date', tripDate);
  drawField(page1, y1, 'Trip Time', tripTime, 260);
  y1 -= 18;
  drawField(page1, y1, 'Passenger Count', `${passengers.length || input.cargo.totalWeightKg || 0} Mutamers`);
  drawField(page1, y1, 'Status', input.status, 260);
  y1 -= 28;

  y1 = drawSectionBox(page1, y1, '3. TERMS & CONDITIONS OF PASSENGER ROAD TRANSPORT');
  const terms = [
    '1. The Carrier (FT International Services) agrees to transport the approved Umrah passengers safely between the specified Origin and Destination in accordance with Saudi TGA & Nusuk regulations.',
    '2. The assigned vehicle is licensed for public/tourist passenger transport, insured, and has passed the mandatory 16-point daily safety inspection prior to departure.',
    '3. Passengers must carry valid passports/Umrah visas at all TGA and Ministry of Interior checkpoints along the route.',
    '4. This contract, together with the attached Passenger Manifest (Page 3) and Inspection Log (Page 4), is cryptographically verifiable via the embedded SHA-256 QR code.',
  ];
  for (const line of terms) {
    page1.drawText(line, {
      x: margin + 8,
      y: y1,
      size: 8.5,
      font: regularFont,
      color: deepSlate,
      maxWidth: page1.getSize().width - margin * 2 - 16,
      lineHeight: 13,
    });
    y1 -= 34;
  }

  y1 -= 16;
  y1 = drawSectionBox(page1, y1, '4. AUTHORIZED SIGNATURES & VERIFICATION');
  page1.drawText('Carrier Representative (FT International)', {
    x: margin + 10,
    y: y1 - 8,
    size: 8.5,
    font: boldFont,
    color: mutedGray,
  });
  page1.drawText('Customer / Group Leader', {
    x: margin + 210,
    y: y1 - 8,
    size: 8.5,
    font: boldFont,
    color: mutedGray,
  });
  page1.drawText('Driver Signature', {
    x: margin + 390,
    y: y1 - 8,
    size: 8.5,
    font: boldFont,
    color: mutedGray,
  });
  if (signatureImage) {
    page1.drawImage(signatureImage, {
      x: margin + 385,
      y: y1 - 62,
      width: 120,
      height: 45,
    });
  }

  // =========================================================================
  // PAGE 2 — JOURNEY & VEHICLE DETAILS (PDF 02)
  // =========================================================================
  const page2 = pdfDoc.addPage(PageSizes.A4);
  let y2 = drawPageChrome(
    page2,
    2,
    'PDF 02 — JOURNEY, DRIVER & VEHICLE DETAILS',
    'بيانات السائق والمركبة وتفاصيل الرحلة'
  );

  y2 = drawSectionBox(page2, y2, '1. DRIVER CREDENTIALS');
  drawField(page2, y2, 'Driver Full Name', input.driver.fullNameEn);
  y2 -= 18;
  drawField(page2, y2, 'Mobile Number', input.driver.mobileNumber || '-');
  drawField(page2, y2, 'Iqama / ID No.', input.driver.identityNumber, 260);
  y2 -= 18;
  drawField(page2, y2, 'Nationality', input.driver.nationality);
  drawField(page2, y2, 'Driver Card No.', input.driver.driverCardNumber || input.driver.licenseNumber, 260);
  y2 -= 28;

  y2 = drawSectionBox(page2, y2, '2. VEHICLE & OPERATING CARD DETAILS');
  drawField(page2, y2, 'Plate Number (EN)', input.vehicle.plateNumberEn);
  drawField(page2, y2, 'Vehicle Model', input.vehicle.vehicleModel || input.vehicle.plateType || 'Hyundai Staria', 260);
  y2 -= 18;
  drawField(page2, y2, 'Operating Card No.', input.vehicle.operatingCardNumber || input.cargo.sealNumber || '-');
  drawField(page2, y2, 'Sequence No.', input.vehicle.sequenceNumber, 260);
  y2 -= 18;
  drawField(page2, y2, 'Chassis (VIN)', input.vehicle.chassisNumber);
  y2 -= 28;

  y2 = drawSectionBox(page2, y2, '3. JOURNEY ROUTE, CUSTOMER & TELEMETRY');
  drawField(page2, y2, 'Customer / Group', customerName);
  y2 -= 20;
  drawField(page2, y2, 'Origin', input.route.originCity);
  y2 -= 20;
  drawField(page2, y2, 'Destination', input.route.destinationCity);
  y2 -= 20;
  drawField(page2, y2, 'Checkpoint / Miqat', input.route.borderCrossing || 'Direct Transfer');
  y2 -= 20;
  drawField(
    page2,
    y2,
    'GPS Stamp',
    input.gps ? `${input.gps.latitude.toFixed(5)}, ${input.gps.longitude.toFixed(5)}` : 'Captured on Device'
  );
  y2 -= 20;
  drawField(page2, y2, 'Notes', input.trip?.notes || 'None');

  // =========================================================================
  // PAGE 3 — APPROVED PASSENGER MANIFEST (PDF 03 — up to 45 rows)
  // =========================================================================
  const page3 = pdfDoc.addPage(PageSizes.A4);
  let y3 = drawPageChrome(
    page3,
    3,
    'PDF 03 - APPROVED PASSENGER MANIFEST',
    'قائمة الركاب المعتمدة'
  );

  y3 = drawSectionBox(
    page3,
    y3,
    `PASSENGER LIST - TOTAL: ${passengers.length} ${passengers.length === 1 ? 'PASSENGER' : 'PASSENGERS'} (MAX 45)`
  );

  // Table Header
  const colX = [margin + 4, margin + 28, margin + 235, margin + 350, margin + 445];
  page3.drawRectangle({
    x: margin,
    y: y3 - 14,
    width: page3.getSize().width - margin * 2,
    height: 16,
    color: saudiGreen,
  });
  const headers = ['#', 'Full Name', 'Passport No.', 'Nationality', 'Visa Type'];
  headers.forEach((h, idx) => {
    page3.drawText(h, {
      x: colX[idx],
      y: y3 - 10,
      size: 8,
      font: boldFont,
      color: rgb(1, 1, 1),
    });
  });
  y3 -= 26;

  if (passengers.length === 0) {
    page3.drawText('No individual passenger rows attached to this manifest.', {
      x: margin + 10,
      y: y3,
      size: 9,
      font: regularFont,
      color: mutedGray,
    });
  } else {
    passengers.forEach((p, idx) => {
      if (idx % 2 === 1) {
        page3.drawRectangle({
          x: margin,
          y: y3 - 3,
          width: page3.getSize().width - margin * 2,
          height: 13.5,
          color: lightBg,
        });
      }
      page3.drawText(String(idx + 1), {
        x: colX[0],
        y: y3,
        size: 8,
        font: boldFont,
        color: deepSlate,
      });
      page3.drawText(sanitizeText(p.fullName, hasUnicodeFont).slice(0, 34), {
        x: colX[1],
        y: y3,
        size: 8,
        font: regularFont,
        color: deepSlate,
      });
      page3.drawText(sanitizeText(p.passportNo, hasUnicodeFont).slice(0, 18), {
        x: colX[2],
        y: y3,
        size: 8,
        font: regularFont,
        color: deepSlate,
      });
      page3.drawText(sanitizeText(p.nationality, hasUnicodeFont).slice(0, 16), {
        x: colX[3],
        y: y3,
        size: 8,
        font: regularFont,
        color: deepSlate,
      });
      page3.drawText(sanitizeText(p.visaType || 'UMRAH', hasUnicodeFont).slice(0, 14), {
        x: colX[4],
        y: y3,
        size: 8,
        font: regularFont,
        color: deepSlate,
      });
      y3 -= 13.5;
    });
  }

  // =========================================================================
  // PAGE 4 — DAILY VEHICLE INSPECTION LOG (PDF 04 — 16 Items)
  // =========================================================================
  const page4 = pdfDoc.addPage(PageSizes.A4);
  let y4 = drawPageChrome(
    page4,
    4,
    'PDF 04 — DAILY VEHICLE INSPECTION LOG',
    'سجل الفحص اليومي للمركبة'
  );

  y4 = drawSectionBox(
    page4,
    y4,
    `16-POINT PRE-TRIP SAFETY CHECKLIST — PLATE: ${input.vehicle.plateNumberEn}`
  );

  page4.drawRectangle({
    x: margin,
    y: y4 - 18,
    width: page4.getSize().width - margin * 2,
    height: 20,
    color: saudiGreen,
  });
  page4.drawText('#', { x: margin + 10, y: y4 - 12, size: 8.5, font: boldFont, color: rgb(1, 1, 1) });
  page4.drawText('Inspection Item', { x: margin + 40, y: y4 - 12, size: 8.5, font: boldFont, color: rgb(1, 1, 1) });
  page4.drawText('Status', { x: margin + 420, y: y4 - 12, size: 8.5, font: boldFont, color: rgb(1, 1, 1) });
  y4 -= 36;

  INSPECTION_LABELS.forEach((item, idx) => {
    const isOk = checklist[item.key];
    page4.drawRectangle({
      x: margin,
      y: y4 - 6,
      width: page4.getSize().width - margin * 2,
      height: 22,
      color: idx % 2 === 1 ? lightBg : rgb(1, 1, 1),
      borderColor: borderGray,
      borderWidth: 0.5,
    });
    page4.drawText(String(idx + 1), {
      x: margin + 10,
      y: y4 + 1,
      size: 9,
      font: boldFont,
      color: deepSlate,
    });
    page4.drawText(item.en, {
      x: margin + 40,
      y: y4 + 1,
      size: 9,
      font: regularFont,
      color: deepSlate,
    });
    page4.drawText(isOk ? 'OK' : 'DEFECT', {
      x: margin + 420,
      y: y4 + 1,
      size: 9,
      font: boldFont,
      color: isOk ? saudiGreen : dangerRed,
    });
    y4 -= 22;
  });

  y4 -= 16;
  drawField(page4, y4, 'Inspection Notes', input.trip?.notes || 'All systems checked prior to departure.');
  y4 -= 26;
  drawField(page4, y4, 'Driver Sign-Off', input.driver.fullNameEn);
  if (signatureImage) {
    page4.drawImage(signatureImage, {
      x: margin + 360,
      y: y4 - 36,
      width: 130,
      height: 45,
    });
  }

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
