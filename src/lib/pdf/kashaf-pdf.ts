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
import ArabicReshaper from 'arabic-reshaper';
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
    tgaLicenseCity?: string | null;
    tgaLicenseIssueDate?: string | null;
    tgaLicenseExpiryDate?: string | null;
    logoUrl?: string | null;
    officeAddress?: string | null;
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
    modelYear?: number | null;
    vehicleColor?: string | null;
    operatingCardNumber?: string | null;
    operatingCardIssueDate?: string | null;
    operatingCardExpiryDate?: string | null;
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

const INSPECTION_GROUPS: Array<{
  titleEn: string;
  titleAr: string;
  items: Array<{ key: keyof InspectionChecklist; en: string; ar: string }>;
}> = [
  {
    titleEn: '01 DASHBOARD INDICATORS',
    titleAr: 'أولا: فحص مؤشرات لوحة القيادة',
    items: [
      { key: 'inspFuelGauge', en: 'Fuel Gauge', ar: 'مؤشر الوقود' },
      { key: 'inspTempGauge', en: 'Temperature Gauge', ar: 'مؤشر الحرارة' },
      { key: 'inspOilPressure', en: 'Oil Pressure', ar: 'ضغط الزيت' },
      { key: 'inspEngineLight', en: 'Engine Check Light', ar: 'لمبة المحرك' },
      { key: 'inspAbsLight', en: 'ABS Warning Light', ar: 'لمبة الفرامل' },
      { key: 'inspWarningLights', en: 'Warning Lights', ar: 'لمبات التحذير' },
    ],
  },
  {
    titleEn: '02 EXTERIOR & MECHANICAL',
    titleAr: 'ثانيا: الفحص الخارجي والفني للمركبة',
    items: [
      { key: 'inspTires', en: 'Tires & Pressure', ar: 'الإطارات والضغط' },
      { key: 'inspHeadlights', en: 'Headlights', ar: 'الأنوار الأمامية' },
      { key: 'inspSignals', en: 'Turn Signals', ar: 'إشارات الانعطاف' },
      { key: 'inspGlassMirrors', en: 'Glass & Mirrors', ar: 'الزجاج والمرايا' },
      { key: 'inspNoLeaks', en: 'No Fluid Leaks', ar: 'عدم وجود تسريبات' },
    ],
  },
  {
    titleEn: '03 SAFETY EQUIPMENT',
    titleAr: 'ثالثا: أدوات ومتطلبات الأمن والسلامة',
    items: [
      { key: 'inspFireExtinguisher', en: 'Fire Extinguisher', ar: 'طفاية الحريق' },
      { key: 'inspWarningTriangle', en: 'Warning Triangle', ar: 'مثلث التحذير' },
      { key: 'inspFirstAid', en: 'First Aid Kit', ar: 'حقيبة الإسعافات' },
      { key: 'inspHammer', en: 'Emergency Hammer', ar: 'مطرقة الطوارئ' },
      { key: 'inspSeatbelts', en: 'Seatbelts', ar: 'أحزمة الأمان' },
    ],
  },
];

let cachedSemiBoldFont: Uint8Array | null = null;
let cachedBoldFont: Uint8Array | null = null;
let cachedStampImage: Uint8Array | null = null;

async function fetchPublicAssetBytes(
  urlPath: string,
  subDir: 'fonts' | 'images' | 'icons',
  minBytes = 1000
): Promise<Uint8Array | null> {
  if (typeof window !== 'undefined') {
    try {
      const res = await fetch(urlPath);
      if (res.ok) {
        const buf = new Uint8Array(await res.arrayBuffer());
        if (buf.length > minBytes) return buf;
      }
    } catch {
      return null;
    }
    return null;
  }

  // Node / server / test runtime fallback: load directly from public/<subDir>/
  try {
    const fileName = urlPath.split('/').pop();
    if (!fileName) return null;
    const dynamicImport = new Function('m', 'return import(m)') as (
      m: string
    ) => Promise<unknown>;
    const fs = (await dynamicImport('node:fs')) as typeof import('node:fs');
    const path = (await dynamicImport('node:path')) as typeof import('node:path');
    const assetPath = path.join(process.cwd(), 'public', subDir, fileName);
    if (fs.existsSync(assetPath)) {
      const buf = new Uint8Array(fs.readFileSync(assetPath));
      if (buf.length > minBytes) return buf;
    }
  } catch {
    return null;
  }
  return null;
}

async function fetchFontBytes(urlPath: string): Promise<Uint8Array | null> {
  return fetchPublicAssetBytes(urlPath, 'fonts', 10000);
}

async function loadCompanyStampBytes(): Promise<Uint8Array | null> {
  if (!cachedStampImage) {
    cachedStampImage = await fetchPublicAssetBytes(
      '/images/ft-company-stamp.png',
      'images',
      1000
    );
  }
  return cachedStampImage;
}

async function loadBundledArabicFonts(provided?: Uint8Array): Promise<{
  semiBold: Uint8Array | null;
  bold: Uint8Array | null;
}> {
  if (provided && provided.length > 0) {
    return { semiBold: provided, bold: provided };
  }
  if (!cachedSemiBoldFont) {
    cachedSemiBoldFont =
      (await fetchFontBytes('/fonts/IBMPlexSansArabic-SemiBold.ttf')) ??
      (await fetchFontBytes('/fonts/NotoSansArabic-SemiBold.ttf')) ??
      (await fetchFontBytes('/fonts/Cairo-Regular.ttf'));
  }
  if (!cachedBoldFont) {
    cachedBoldFont =
      (await fetchFontBytes('/fonts/IBMPlexSansArabic-Bold.ttf')) ??
      (await fetchFontBytes('/fonts/NotoSansArabic-Bold.ttf')) ??
      cachedSemiBoldFont;
  }
  return { semiBold: cachedSemiBoldFont, bold: cachedBoldFont };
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

function stripUnsafeUnicode(input: string | null | undefined): string {
  return (input ?? '')
    .toString()
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\uFFFD]/g, '')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/[→➔➜]/g, '->')
    .replace(/[←]/g, '<-')
    .replace(/[—–]/g, '-')
    .replace(/[•]/g, '|')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeAscii(input: string | null | undefined): string {
  const cleaned = stripUnsafeUnicode(input)
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || '-';
}

function reshapeArabicSafe(text: string): string {
  try {
    const mod = ArabicReshaper as unknown as {
      convertArabic?: (s: string) => string;
      reshape?: (s: string) => string;
      default?: { convertArabic?: (s: string) => string; reshape?: (s: string) => string };
    };
    const fn =
      mod?.convertArabic ??
      mod?.reshape ??
      mod?.default?.convertArabic ??
      mod?.default?.reshape;
    return typeof fn === 'function' ? fn(text) : text;
  } catch {
    return text;
  }
}

/**
 * Reshapes pure Arabic text with arabic-reshaper while preserving natural word order
 * for clean RTL rendering with IBM Plex Sans Arabic (subset: false) in pdf-lib.
 */
function preparePureArabic(text: string): string {
  const cleaned = stripUnsafeUnicode(text).replace(/[\u0660-\u0669]/g, (d) =>
    String(d.charCodeAt(0) - 0x0660)
  );
  if (!cleaned) return '';
  return reshapeArabicSafe(cleaned);
}

function filterValidGlyphs(text: string, font: PDFFont, size: number): string {
  try {
    font.widthOfTextAtSize(text, size);
    return text;
  } catch {
    const safeChars: string[] = [];
    for (const ch of Array.from(text)) {
      try {
        font.widthOfTextAtSize(ch, size);
        safeChars.push(ch);
      } catch {
        // Drop glyph that triggers fontkit GPOS null xCoordinate
      }
    }
    return safeChars.join('').trim();
  }
}

function safeMeasureWidth(text: string, font: PDFFont, size: number): number {
  try {
    return font.widthOfTextAtSize(text, size);
  } catch {
    return text.length * size * 0.5;
  }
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
  pdfDoc.setTitle(`FT_Journey_Manifest_${input.manifestNumber}`);
  pdfDoc.setAuthor(input.company.nameEn);
  pdfDoc.setSubject(`${sanitizeAscii(input.company.nameEn || 'FT International Services')} — Official 4-Page Bilingual Umrah Journey Manifest`);

  const enRegular: PDFFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const enBold: PDFFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  let arRegular: PDFFont = enRegular;
  let arBold: PDFFont = enBold;
  let hasArabicFont = false;

  const { semiBold: semiBoldBytes, bold: boldBytes } =
    await loadBundledArabicFonts(input.arabicFontBytes);
  if (semiBoldBytes) {
    try {
      pdfDoc.registerFontkit(fontkit);
      arRegular = await pdfDoc.embedFont(semiBoldBytes, { subset: false });
      arBold = boldBytes
        ? await pdfDoc.embedFont(boldBytes, { subset: false })
        : arRegular;
      arRegular.widthOfTextAtSize('A', 10);
      arBold.widthOfTextAtSize('A', 10);
      hasArabicFont = true;
    } catch {
      arRegular = enRegular;
      arBold = enBold;
      hasArabicFont = false;
    }
  }

  const qrImage: PDFImage = await pdfDoc.embedPng(dataUrlToUint8Array(qrDataUrl));

  let signatureImage: PDFImage | null = null;
  if (input.signatureDataUrl) {
    try {
      signatureImage = await pdfDoc.embedPng(
        dataUrlToUint8Array(input.signatureDataUrl)
      );
    } catch {
      signatureImage = null;
    }
  }

  let stampImage: PDFImage | null = null;
  const stampBytes = await loadCompanyStampBytes();
  if (stampBytes) {
    try {
      stampImage = await pdfDoc.embedPng(stampBytes);
    } catch {
      stampImage = null;
    }
  }

  // Embed company custom logo (with fallback to default FT icon) for every page header
  let companyLogoImage: PDFImage | null = null;
  const tryEmbedLogoBytes = async (bytes: Uint8Array, isJpg = false): Promise<PDFImage | null> => {
    try {
      return isJpg ? await pdfDoc.embedJpg(bytes) : await pdfDoc.embedPng(bytes);
    } catch {
      try {
        return isJpg ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);
      } catch {
        return null;
      }
    }
  };
  if (input.company.logoUrl) {
    try {
      if (input.company.logoUrl.startsWith('data:')) {
        const isJpg = input.company.logoUrl.includes('image/jpeg') || input.company.logoUrl.includes('image/jpg');
        companyLogoImage = await tryEmbedLogoBytes(dataUrlToUint8Array(input.company.logoUrl), isJpg);
      } else if (input.company.logoUrl.startsWith('/')) {
        const subDir = input.company.logoUrl.startsWith('/icons/') ? 'icons' : 'images';
        const isJpg = /\.(jpe?g)$/i.test(input.company.logoUrl);
        const relBytes = await fetchPublicAssetBytes(input.company.logoUrl, subDir, 2000).catch(() => null);
        if (relBytes) {
          companyLogoImage = await tryEmbedLogoBytes(relBytes, isJpg);
        }
      } else if (typeof window !== 'undefined') {
        const logoRes = await fetch(input.company.logoUrl);
        if (logoRes.ok) {
          const buf = new Uint8Array(await logoRes.arrayBuffer());
          companyLogoImage = await tryEmbedLogoBytes(buf, input.company.logoUrl.toLowerCase().endsWith('.jpg'));
        }
      }
    } catch {
      companyLogoImage = null;
    }
  }
  if (!companyLogoImage) {
    const fallbackLogoBytes = await fetchPublicAssetBytes('/icons/icon-192.png', 'images', 500).catch(() => null);
    if (fallbackLogoBytes) {
      companyLogoImage = await tryEmbedLogoBytes(fallbackLogoBytes, false);
    }
  }

  const companyNameEnUpper = sanitizeAscii(input.company.nameEn || 'FT International Services').toUpperCase();
  const companyNameArDisplay = input.company.nameAr || 'شركة اف تي انترناشونال سيرفيسز';
  const companyCrDisplay = sanitizeAscii(input.company.crNumber || '7054629014');
  const companyOfficeDisplay = sanitizeAscii(
    input.company.officeAddress ||
      'Abdul Mohsin Ibn Abdul Aziz Street 6500, Al Jumuah District, Madinah 42316, Saudi Arabia'
  );

  const brandNavy = rgb(0.086, 0.149, 0.341); // #162657
  const brandNavyLight = rgb(0.149, 0.235, 0.514); // #263C83
  const brandOrange = rgb(0.957, 0.486, 0.125); // #F47C20
  const saudiGreen = brandNavy;
  const deepSlate = rgb(0.086, 0.149, 0.341); // #162657
  const mutedGray = rgb(0.35, 0.4, 0.48);
  const borderGray = rgb(0.8, 0.84, 0.9);
  const lightBg = rgb(0.945, 0.96, 0.99);
  const statusOkGreen = rgb(0, 0.424, 0.208);
  const dangerRed = rgb(0.75, 0.12, 0.12);
  const white = rgb(1, 1, 1);

  const margin = 32;
  const issuedAt = input.issuedAt ?? new Date().toISOString();
  const tripDate = input.trip?.tripDate || issuedAt.slice(0, 10);
  const tripTime = input.trip?.tripTime || issuedAt.slice(11, 16);
  const customerName = sanitizeAscii(
    input.trip?.customerName ||
      input.cargo.descriptionEn ||
      input.cargo.descriptionAr ||
      'Umrah Group'
  );
  const passengers = (input.passengers ?? []).slice(0, 45);
  const checklist: InspectionChecklist = {
    ...DEFAULT_INSPECTION_CHECKLIST,
    ...(input.inspectionChecklist ?? {}),
  };

  // Dedicated left-aligned English text drawer (strictly ASCII/Helvetica, zero BiDi mixing)
  const drawEn = (
    page: PDFPage,
    text: string | null | undefined,
    x: number,
    y: number,
    size: number,
    color = deepSlate,
    bold = false,
    maxWidth?: number
  ) => {
    const clean = sanitizeAscii(text);
    page.drawText(clean, {
      x,
      y,
      size,
      font: bold ? enBold : enRegular,
      color,
      ...(maxWidth ? { maxWidth, lineHeight: size + 2.5 } : {}),
    });
  };

  // Dedicated right-aligned Arabic text drawer that separates ASCII digit runs
  // into LTR Helvetica segments so numbers (e.g. 7054629014, 39, 40) NEVER reverse.
  const drawArRight = (
    page: PDFPage,
    arabicText: string,
    rightX: number,
    y: number,
    size: number,
    color = deepSlate,
    bold = false
  ) => {
    if (!hasArabicFont) return;
    const cleaned = stripUnsafeUnicode(arabicText).replace(/[\u0660-\u0669]/g, (d) =>
      String(d.charCodeAt(0) - 0x0660)
    );
    if (!cleaned) return;
    const arFont = bold ? arBold : arRegular;
    const numFont = bold ? enBold : enRegular;

    // Split into alternating Arabic and ASCII digit/code tokens
    const parts = cleaned.split(/([0-9]+(?:[/-][0-9]+)*)/g).filter((p) => p.length > 0);
    let cursorX = rightX;

    for (const part of parts) {
      const isDigits = /^[0-9]+(?:[/-][0-9]+)*$/.test(part);
      if (isDigits) {
        const w = safeMeasureWidth(part, numFont, size);
        cursorX -= w;
        try {
          page.drawText(part, {
            x: Math.max(margin, cursorX),
            y,
            size,
            font: numFont,
            color,
          });
        } catch {
          // Safe guard
        }
      } else {
        const prepared = reshapeArabicSafe(part);
        const safeStr = filterValidGlyphs(prepared, arFont, size);
        if (!safeStr) continue;
        const w = safeMeasureWidth(safeStr, arFont, size);
        cursorX -= w;
        try {
          page.drawText(safeStr, {
            x: Math.max(margin, cursorX),
            y,
            size,
            font: arFont,
            color,
          });
        } catch {
          // Skip unrenderable glyph safely without throwing xCoordinate
        }
      }
    }
  };

  const drawBilingualChrome = (
    page: PDFPage,
    pageNum: number,
    titleEn: string,
    titleAr: string
  ): number => {
    const { width, height } = page.getSize();
    const headerHeight = 100;
    const badgeSize = 56;
    const badgeInner = 52;
    const badgeY = height - 78;
    const qrLeft = width - margin - badgeSize;
    const arRightEdge = qrLeft - 12;

    page.drawRectangle({
      x: 0,
      y: height - headerHeight,
      width,
      height: headerHeight,
      color: brandNavy,
    });
    // Crisp Orange accent bar under Navy header
    page.drawRectangle({
      x: 0,
      y: height - headerHeight - 3,
      width,
      height: 3,
      color: brandOrange,
    });

    // Equal-sized Company Logo container (56x56, 52x52 inner) on the top-left
    const textLeft = companyLogoImage ? margin + badgeSize + 12 : margin;
    if (companyLogoImage) {
      page.drawRectangle({
        x: margin,
        y: badgeY,
        width: badgeSize,
        height: badgeSize,
        color: white,
      });
      page.drawImage(companyLogoImage, {
        x: margin + 2,
        y: badgeY + 2,
        width: badgeInner,
        height: badgeInner,
      });
    }

    // Row 1: Identical 12.5pt Bold Company Name (EN left + AR right)
    drawEn(page, companyNameEnUpper.slice(0, 26), textLeft, height - 26, 12.5, white, true);
    drawArRight(page, companyNameArDisplay, arRightEdge, height - 26, 12.5, white, true);

    // Row 2: Page EN + Title EN (left) + Title AR + Page AR (right)
    drawEn(page, `PAGE ${pageNum}/4 - ${titleEn}`, textLeft, height - 46, 8.5, rgb(1, 0.88, 0.76), true);
    drawArRight(page, `${titleAr} - صفحة ${pageNum} من 4`, arRightEdge, height - 46, 8.5, rgb(1, 0.88, 0.76), true);

    // Row 3: Metadata EN (strictly bounded between Logo & QR)
    drawEn(
      page,
      `Unified No: ${companyCrDisplay} | TGA: ${input.company.tgaLicenseNumber} | Trip: ${input.manifestNumber} | Date: ${tripDate}`,
      textLeft,
      height - 64,
      7.2,
      rgb(0.88, 0.92, 0.98),
      false,
      arRightEdge - textLeft
    );
    // Row 4: Arabic LLC / Unified No (distinct line, right-aligned before QR)
    drawArRight(
      page,
      `شركة ذات مسؤولية محدودة | الرقم الوطني الموحد: ${companyCrDisplay}`,
      arRightEdge,
      height - 80,
      7.5,
      rgb(0.88, 0.92, 0.98),
      false
    );

    // Equal-sized Top-right QR verification code (56x56, 52x52 inner)
    page.drawRectangle({
      x: qrLeft,
      y: badgeY,
      width: badgeSize,
      height: badgeSize,
      color: white,
    });
    page.drawImage(qrImage, {
      x: qrLeft + 2,
      y: badgeY + 2,
      width: badgeInner,
      height: badgeInner,
    });

    // Footer with Company Unified No, Madinah Address, SHA-256 & Page X/4
    page.drawLine({
      start: { x: margin, y: 40 },
      end: { x: width - margin, y: 40 },
      thickness: 0.9,
      color: brandOrange,
    });
    drawEn(
      page,
      `${companyNameEnUpper} | Unified No. ${companyCrDisplay}`,
      margin,
      28,
      7,
      brandNavy,
      true
    );
    drawArRight(
      page,
      `${companyNameArDisplay} | الرقم الوطني الموحد ${companyCrDisplay}`,
      width - margin,
      28,
      7,
      brandNavy,
      true
    );
    drawEn(
      page,
      `OFFICE: ${companyOfficeDisplay}`,
      margin,
      18,
      6.5,
      mutedGray
    );
    drawEn(
      page,
      `SHA-256: ${sha256Hash.slice(0, 32)}... | PAGE ${pageNum}/4`,
      margin,
      9,
      6.5,
      mutedGray
    );
    drawArRight(
      page,
      `صفحة ${pageNum} من 4`,
      width - margin,
      9,
      7,
      brandNavyLight,
      true
    );

    return height - headerHeight - 18;
  };

  const drawBilingualSection = (
    page: PDFPage,
    y: number,
    titleEn: string,
    titleAr: string
  ): number => {
    const { width } = page.getSize();
    const contentWidth = width - margin * 2;
    page.drawRectangle({
      x: margin,
      y: y - 19,
      width: contentWidth,
      height: 19,
      color: lightBg,
      borderColor: borderGray,
      borderWidth: 0.8,
    });
    drawEn(page, titleEn, margin + 8, y - 13, 8.5, saudiGreen, true);
    drawArRight(page, titleAr, width - margin - 8, y - 13, 8.5, saudiGreen, true);
    return y - 30;
  };

  const drawBilingualField = (
    page: PDFPage,
    y: number,
    labelEn: string,
    labelAr: string,
    value: string | null | undefined
  ) => {
    const { width } = page.getSize();
    drawEn(page, `${labelEn}:`, margin + 8, y, 8, mutedGray, true);
    drawEn(page, value, margin + 135, y, 8.5, deepSlate, false);
    drawArRight(page, labelAr, width - margin - 8, y, 8, mutedGray, true);
  };

  // =========================================================================
  // PAGE 1 — ROAD TRANSPORT CONTRACT / عقد نقل على الطرق البرية
  // =========================================================================
  const page1 = pdfDoc.addPage(PageSizes.A4);
  const w1 = page1.getSize().width;
  let y1 = drawBilingualChrome(
    page1,
    1,
    'ROAD TRANSPORT CONTRACT',
    'عقد نقل على الطرق البرية'
  );

  // Legal Preamble (EN left + AR right, separated cleanly)
  drawEn(
    page1,
    `Pursuant to Articles (39) and (40) of the Saudi Transport General Authority (TGA) Regulations for Specialized Passenger Transport, this Road Transport Contract is executed between ${companyNameEnUpper} (Carrier) and the Customer below.`,
    margin + 4,
    y1,
    8,
    deepSlate,
    false,
    w1 - margin * 2 - 8
  );
  y1 -= 24;
  drawArRight(
    page1,
    'استنادا إلى المادتين 39 و 40 من لائحة الهيئة العامة للنقل تم إبرام عقد النقل البري هذا بين الناقل والعميل',
    w1 - margin - 4,
    y1,
    8.5,
    saudiGreen,
    true
  );
  y1 -= 16;

  y1 = drawBilingualSection(page1, y1, 'JOURNEY DETAILS', 'بيانات الرحلة');
  drawBilingualField(page1, y1, 'Customer Name', 'اسم العميل', customerName);
  y1 -= 19;
  drawBilingualField(page1, y1, 'Journey Date & Time', 'تاريخ ووقت الرحلة', `${tripDate}  ${tripTime}`);
  y1 -= 19;
  drawBilingualField(page1, y1, 'Pick-up Location', 'نقطة الانطلاق', input.route.originCity);
  y1 -= 19;
  drawBilingualField(page1, y1, 'Drop-off Location', 'نقطة الوصول', input.route.destinationCity);
  y1 -= 19;
  drawBilingualField(
    page1,
    y1,
    'Total Passengers',
    'عدد الركاب',
    `${passengers.length} ${passengers.length === 1 ? 'Passenger' : 'Passengers'}`
  );
  y1 -= 26;

  y1 = drawBilingualSection(page1, y1, 'TERMS & CONDITIONS', 'بنود وشروط الاتفاق');
  const clauses: Array<{ en: string; ar: string }> = [
    {
      en: '1. Scope of Service: The Carrier agrees to provide a licensed, air-conditioned vehicle and certified driver to safely transport approved Umrah passengers between the specified Pick-up and Drop-off locations.',
      ar: 'نطاق الخدمة: يلتزم الناقل بتوفير مركبة مرخصة وسائق معتمد لنقل المعتمرين بأمان',
    },
    {
      en: '2. Cancellation & Replacement Policy: In the event of any mechanical issue, the Carrier shall immediately dispatch an equivalent replacement vehicle at no extra cost to the Customer.',
      ar: 'سياسة الإلغاء والاستبدال: في حال حدوث عطل فني يلتزم الناقل بتوفير مركبة بديلة فورا',
    },
    {
      en: '3. Regulatory Compliance: This contract is governed by Saudi TGA and Nusuk regulations. All passengers must carry valid passports, visas, or residency IDs at all checkpoints.',
      ar: 'الالتزام بالاشتراطات النظامية: يخضع العقد لأنظمة الهيئة العامة للنقل ونسك',
    },
  ];
  for (const c of clauses) {
    drawEn(page1, c.en, margin + 6, y1, 8, deepSlate, false, w1 - margin * 2 - 12);
    y1 -= 24;
    drawArRight(page1, c.ar, w1 - margin - 6, y1, 8, mutedGray, false);
    y1 -= 16;
  }

  y1 -= 6;
  y1 = drawBilingualSection(page1, y1, 'ACKNOWLEDGEMENT & APPROVAL', 'اعتمادات الأطراف والتوقيع');
  const sigBoxes = [
    { en: 'CUSTOMER', ar: 'اعتماد العميل' },
    { en: 'CARRIER', ar: 'اعتماد الناقل' },
    { en: 'COMPANY STAMP', ar: 'ختم الشركة' },
  ];
  const boxGap = 12;
  const boxW = (w1 - margin * 2 - boxGap * 2) / 3;
  sigBoxes.forEach((box, idx) => {
    const x = margin + idx * (boxW + boxGap);
    drawEn(page1, box.en, x + 2, y1 - 2, 7.5, brandNavy, true);
    drawArRight(page1, box.ar, x + boxW - 2, y1 - 2, 7.5, brandNavy, true);
    page1.drawRectangle({
      x,
      y: y1 - 76,
      width: boxW,
      height: 66,
      borderColor: borderGray,
      borderWidth: 0.85,
    });
  });
  const col0X = margin;
  const col1X = margin + (boxW + boxGap);
  const col2X = margin + 2 * (boxW + boxGap);
  // Customer box details
  drawEn(page1, customerName.slice(0, 24), col0X + 8, y1 - 28, 7.8, deepSlate, true);
  drawArRight(page1, 'معتمد نظاما', col0X + boxW - 8, y1 - 56, 8, statusOkGreen, true);
  // Carrier box details + driver signature or crisp digital verification approval
  drawEn(page1, companyNameEnUpper.slice(0, 24), col1X + 8, y1 - 24, 7.4, brandNavy, true);
  drawEn(page1, `Unified No: ${companyCrDisplay}`, col1X + 8, y1 - 36, 7, mutedGray, false);
  if (signatureImage) {
    page1.drawImage(signatureImage, {
      x: col1X + 12,
      y: y1 - 72,
      width: 110,
      height: 30,
    });
  } else {
    drawEn(page1, 'Digitally Verified', col1X + 8, y1 - 54, 7.6, statusOkGreen, true);
    drawArRight(page1, 'معتمد إلكترونياً', col1X + boxW - 8, y1 - 66, 7.8, statusOkGreen, true);
  }
  // Company Stamp box — center circular blue FT International Services stamp cleanly
  if (stampImage) {
    page1.drawImage(stampImage, {
      x: col2X + (boxW - 54) / 2,
      y: y1 - 70,
      width: 54,
      height: 54,
    });
  }

  // =========================================================================
  // PAGE 2 — DRIVER & VEHICLE / بيانات السائق والمركبة والرحلة
  // =========================================================================
  const page2 = pdfDoc.addPage(PageSizes.A4);
  const w2 = page2.getSize().width;
  let y2 = drawBilingualChrome(
    page2,
    2,
    'DRIVER & VEHICLE DETAILS',
    'بيانات السائق والمركبة والرحلة'
  );

  y2 = drawBilingualSection(page2, y2, 'DRIVER INFORMATION', 'بيانات السائق');
  drawBilingualField(page2, y2, 'Driver Name', 'اسم السائق', input.driver.fullNameEn);
  y2 -= 20;
  drawBilingualField(page2, y2, 'Mobile Number', 'رقم الجوال', input.driver.mobileNumber || '-');
  y2 -= 20;
  drawBilingualField(page2, y2, 'Iqama / ID No.', 'رقم الهوية والإقامة', input.driver.identityNumber);
  y2 -= 20;
  drawBilingualField(
    page2,
    y2,
    'Driver Card No.',
    'رقم بطاقة السائق',
    input.driver.driverCardNumber || input.driver.licenseNumber
  );
  y2 -= 28;

  y2 = drawBilingualSection(page2, y2, 'VEHICLE INFORMATION', 'بيانات المركبة');
  drawBilingualField(page2, y2, 'Vehicle Plate', 'رقم اللوحة', input.vehicle.plateNumberEn);
  y2 -= 20;
  const baseModelDisplay =
    input.vehicle.vehicleModel || input.vehicle.plateType || 'Hyundai STARIA';
  const yearSuffix =
    input.vehicle.modelYear && !baseModelDisplay.includes(String(input.vehicle.modelYear))
      ? ` ${input.vehicle.modelYear}`
      : '';
  const colorAscii = input.vehicle.vehicleColor
    ? sanitizeAscii(
        input.vehicle.vehicleColor.match(/\(([^)]+)\)/)?.[1] ?? input.vehicle.vehicleColor
      ).trim()
    : '';
  const modelLine = `${sanitizeAscii(baseModelDisplay)}${yearSuffix}${colorAscii ? ` | ${colorAscii}` : ''}`;
  drawBilingualField(page2, y2, 'Vehicle Model', 'طراز ونوع المركبة', modelLine);
  y2 -= 20;
  const opCardBase = input.vehicle.operatingCardNumber || input.cargo.sealNumber || '-';
  const opCardValidity =
    input.vehicle.operatingCardIssueDate && input.vehicle.operatingCardExpiryDate
      ? ` (${String(input.vehicle.operatingCardIssueDate).slice(0, 10)} to ${String(input.vehicle.operatingCardExpiryDate).slice(0, 10)})`
      : '';
  drawBilingualField(
    page2,
    y2,
    'Operating Card No.',
    'رقم بطاقة التشغيل',
    `${opCardBase}${opCardValidity}`
  );
  y2 -= 20;
  const tgaLicenseDisplay =
    input.company.tgaLicenseNumber && input.company.tgaLicenseNumber !== '-'
      ? input.company.tgaLicenseNumber
      : '35/00009764';
  const tgaCityAscii = sanitizeAscii(input.company.tgaLicenseCity || 'Nufi').replace(/\/.*$/, '').trim();
  drawBilingualField(
    page2,
    y2,
    'TGA License No.',
    'رقم ترخيص النقل',
    `${tgaLicenseDisplay}${tgaCityAscii ? ` | ${tgaCityAscii}` : ''}`
  );
  y2 -= 28;

  y2 = drawBilingualSection(page2, y2, 'ROUTE & NOTES', 'مسار الرحلة والملاحظات');
  drawBilingualField(
    page2,
    y2,
    'Route',
    'مسار الرحلة',
    `${sanitizeAscii(input.route.originCity)} -> ${sanitizeAscii(input.route.destinationCity)}`
  );
  y2 -= 20;
  drawBilingualField(
    page2,
    y2,
    'Checkpoint / Miqat',
    'نقطة التفتيش',
    input.route.borderCrossing || 'Direct Transfer'
  );
  y2 -= 20;
  drawBilingualField(page2, y2, 'Date & Time', 'التاريخ والوقت', `${tripDate}  ${tripTime}`);
  y2 -= 20;
  drawBilingualField(page2, y2, 'Notes', 'ملاحظات', input.trip?.notes || 'None');
  y2 -= 36;

  // Checkpoint Security Notice Box (EN left + AR right cleanly stacked)
  page2.drawRectangle({
    x: margin,
    y: y2 - 58,
    width: w2 - margin * 2,
    height: 62,
    color: rgb(1, 0.97, 0.92),
    borderColor: rgb(0.85, 0.55, 0.1),
    borderWidth: 1,
  });
  drawEn(
    page2,
    'SECURITY & CHECKPOINT NOTICE: All listed passenger records must match official passports, Umrah visas, or IDs at Saudi TGA and Highway Security checkpoints.',
    margin + 10,
    y2 - 14,
    8,
    rgb(0.55, 0.3, 0.05),
    true,
    w2 - margin * 2 - 20
  );
  drawArRight(
    page2,
    'تنبيه أمني وتشغيلي: يجب مطابقة بيانات الركاب مع وثائق الهوية والجوازات عند نقاط التفتيش',
    w2 - margin - 10,
    y2 - 46,
    8.5,
    rgb(0.55, 0.3, 0.05),
    true
  );

  // =========================================================================
  // PAGE 3 — PASSENGER MANIFEST / قائمة الركاب المعتمدة (45-row bordered table)
  // =========================================================================
  const page3 = pdfDoc.addPage(PageSizes.A4);
  const w3 = page3.getSize().width;
  let y3 = drawBilingualChrome(
    page3,
    3,
    'PASSENGER MANIFEST',
    'قائمة الركاب المعتمدة'
  );

  y3 = drawBilingualSection(
    page3,
    y3,
    `PASSENGER LIST - TOTAL: ${passengers.length} ${passengers.length === 1 ? 'PASSENGER' : 'PASSENGERS'} (MAX 45)`,
    'قائمة الركاب المعتمدة'
  );

  const colX = [margin + 4, margin + 28, margin + 245, margin + 355, margin + 450];
  page3.drawRectangle({
    x: margin,
    y: y3 - 17,
    width: w3 - margin * 2,
    height: 19,
    color: saudiGreen,
  });
  drawEn(page3, '#', colX[0], y3 - 11, 7.5, white, true);
  drawEn(page3, 'FULL NAME', colX[1], y3 - 11, 7.5, white, true);
  drawEn(page3, 'PASSPORT', colX[2], y3 - 11, 7.5, white, true);
  drawEn(page3, 'NATIONALITY', colX[3], y3 - 11, 7.5, white, true);
  drawEn(page3, 'VISA', colX[4], y3 - 11, 7.5, white, true);
  y3 -= 29;

  const rowHeight = 14.5;
  const rowCount = Math.max(1, passengers.length);
  for (let idx = 0; idx < rowCount; idx++) {
    const p = passengers[idx];
    page3.drawRectangle({
      x: margin,
      y: y3 - 3,
      width: w3 - margin * 2,
      height: rowHeight,
      color: idx % 2 === 1 ? lightBg : white,
      borderColor: borderGray,
      borderWidth: 0.4,
    });
    if (p) {
      drawEn(page3, String(idx + 1), colX[0], y3 + 0.5, 7.5, mutedGray, true);
      const cleanName = (p.fullName || '').trim();
      const hasArName = /[\u0600-\u06FF]/.test(cleanName);
      if (hasArName && hasArabicFont) {
        drawArRight(page3, cleanName.slice(0, 42), colX[2] - 8, y3 + 0.5, 7.5, deepSlate);
      } else {
        drawEn(page3, sanitizeAscii(cleanName).slice(0, 42), colX[1], y3 + 0.5, 7.5, deepSlate);
      }
      drawEn(page3, sanitizeAscii(p.passportNo).slice(0, 18), colX[2], y3 + 0.5, 7.5, deepSlate);
      const cleanNat = (p.nationality || '').trim();
      const hasArNat = /[\u0600-\u06FF]/.test(cleanNat);
      if (hasArNat && hasArabicFont) {
        drawArRight(page3, cleanNat.slice(0, 20), colX[4] - 8, y3 + 0.5, 7.5, deepSlate);
      } else {
        drawEn(page3, sanitizeAscii(cleanNat).slice(0, 20), colX[3], y3 + 0.5, 7.5, deepSlate);
      }
      drawEn(page3, sanitizeAscii(p.visaType || 'UMRAH').slice(0, 16), colX[4], y3 + 0.5, 7.5, deepSlate);
    } else {
      drawEn(page3, 'No passengers listed', colX[1], y3 + 0.5, 7.5, mutedGray);
    }
    y3 -= rowHeight;
  }

  // =========================================================================
  // PAGE 4 — DAILY VEHICLE INSPECTION LOG / سجل الفحص اليومي للمركبة
  // =========================================================================
  const page4 = pdfDoc.addPage(PageSizes.A4);
  const w4 = page4.getSize().width;
  let y4 = drawBilingualChrome(
    page4,
    4,
    'DAILY VEHICLE INSPECTION LOG',
    'سجل الفحص اليومي للمركبة'
  );

  drawEn(
    page4,
    `Driver: ${sanitizeAscii(input.driver.fullNameEn)} | Plate: ${sanitizeAscii(input.vehicle.plateNumberEn)} | Date: ${tripDate} | Time: ${tripTime}`,
    margin + 4,
    y4,
    8.5,
    deepSlate,
    true
  );
  y4 -= 18;

  let itemCounter = 1;
  for (const group of INSPECTION_GROUPS) {
    y4 = drawBilingualSection(page4, y4, group.titleEn, group.titleAr);
    for (const item of group.items) {
      const isOk = checklist[item.key];
      const statusColor = isOk ? statusOkGreen : dangerRed;

      page4.drawRectangle({
        x: margin,
        y: y4 - 4,
        width: w4 - margin * 2,
        height: 19,
        color: itemCounter % 2 === 0 ? lightBg : white,
        borderColor: borderGray,
        borderWidth: 0.4,
      });

      // Column 1: Index + English Label (left)
      drawEn(page4, String(itemCounter), margin + 8, y4 + 1, 8, mutedGray, true);
      drawEn(page4, item.en, margin + 30, y4 + 1, 8.5, deepSlate, false);

      // Column 2: Pure Arabic Label (right-aligned before status columns)
      drawArRight(page4, item.ar, w4 - margin - 115, y4 + 1, 8.5, deepSlate, false);

      // Column 3: Status EN (Helvetica-Bold) + Status AR (IBM Plex Bold) — SEPARATE calls!
      drawEn(page4, isOk ? 'OK' : 'DEFECT', w4 - margin - 95, y4 + 1, 8, statusColor, true);
      drawArRight(
        page4,
        isOk ? 'سليم' : 'غير سليم',
        w4 - margin - 8,
        y4 + 1,
        8.5,
        statusColor,
        true
      );

      itemCounter += 1;
      y4 -= 19;
    }
    y4 -= 8;
  }

  y4 -= 6;
  y4 = drawBilingualSection(
    page4,
    y4,
    'DRIVER DECLARATION & COMPANY APPROVAL',
    'إقرار السائق واعتماد الفحص'
  );
  // Left box: Driver Declaration (295pt wide)
  page4.drawRectangle({
    x: margin,
    y: y4 - 64,
    width: 295,
    height: 62,
    borderColor: borderGray,
    borderWidth: 0.85,
  });
  drawEn(page4, `Driver: ${sanitizeAscii(input.driver.fullNameEn)}`, margin + 8, y4 - 16, 8, brandNavy, true);
  drawArRight(
    page4,
    'أقر بأنني قمت بفحص المركبة وأنها صالحة للتشغيل',
    margin + 287,
    y4 - 30,
    7.5,
    mutedGray,
    false
  );
  if (signatureImage) {
    page4.drawImage(signatureImage, {
      x: margin + 10,
      y: y4 - 60,
      width: 105,
      height: 28,
    });
  } else {
    drawEn(page4, 'Digitally Verified', margin + 8, y4 - 46, 8, statusOkGreen, true);
    drawEn(
      page4,
      `Driver ID: ${sanitizeAscii(input.driver.identityNumber)}`,
      margin + 8,
      y4 - 57,
      7,
      mutedGray,
      false
    );
    drawArRight(page4, 'معتمد إلكترونياً', margin + 287, y4 - 52, 8, statusOkGreen, true);
  }
  // Right box: Company Approval (224pt wide) + Circular Blue Stamp (50x50)
  const compBoxX = margin + 307;
  const compBoxW = w4 - margin - compBoxX;
  page4.drawRectangle({
    x: compBoxX,
    y: y4 - 66,
    width: compBoxW,
    height: 64,
    borderColor: borderGray,
    borderWidth: 0.85,
  });
  drawEn(page4, 'COMPANY APPROVAL', compBoxX + 8, y4 - 14, 7.5, brandNavy, true);
  drawArRight(page4, 'اعتماد الشركة', compBoxX + compBoxW - 62, y4 - 26, 7.5, brandNavy, true);
  drawEn(page4, companyNameEnUpper.slice(0, 22), compBoxX + 8, y4 - 40, 7, mutedGray, false);
  drawEn(page4, `Unified No: ${companyCrDisplay}`, compBoxX + 8, y4 - 52, 7, mutedGray, false);
  if (stampImage) {
    page4.drawImage(stampImage, {
      x: compBoxX + compBoxW - 56,
      y: y4 - 59,
      width: 50,
      height: 50,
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
