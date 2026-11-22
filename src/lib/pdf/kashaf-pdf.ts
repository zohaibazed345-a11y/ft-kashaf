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

const INSPECTION_GROUPS: Array<{
  titleEn: string;
  titleAr: string;
  items: Array<{ key: keyof InspectionChecklist; en: string; ar: string }>;
}> = [
  {
    titleEn: '01 DASHBOARD INDICATORS',
    titleAr: 'أولاً: فحص مؤشرات لوحة القيادة',
    items: [
      { key: 'inspFuelGauge', en: 'Fuel Gauge', ar: 'مؤشر الوقود' },
      { key: 'inspTempGauge', en: 'Temperature Gauge', ar: 'مؤشر الحرارة' },
      { key: 'inspOilPressure', en: 'Oil Pressure', ar: 'ضغط الزيت' },
      { key: 'inspEngineLight', en: 'Engine Check Light', ar: 'لمبة المحرك' },
      { key: 'inspAbsLight', en: 'ABS Warning Light', ar: 'لمبة ABS' },
      { key: 'inspWarningLights', en: 'Warning Lights', ar: 'لمبات التحذير' },
    ],
  },
  {
    titleEn: '02 EXTERIOR & MECHANICAL',
    titleAr: 'ثانياً: الفحص الخارجي والفني للمركبة',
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
    titleAr: 'ثالثاً: أدوات ومتطلبات الأمن والسلامة',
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

async function fetchFontBytes(urlPath: string): Promise<Uint8Array | null> {
  if (typeof window !== 'undefined') {
    try {
      const res = await fetch(urlPath);
      if (res.ok) {
        const buf = new Uint8Array(await res.arrayBuffer());
        if (buf.length > 10000) return buf;
      }
    } catch {
      return null;
    }
  }
  return null;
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

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
const ARABIC_RUN_REGEX =
  /([\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+(?:\s+[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+)*)/g;

/**
 * Strips control chars, zero-width/bidi-override chars, replacement chars,
 * and Arabic diacritics/tashkeel that can trigger fontkit GPOS null xCoordinate errors.
 */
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

/**
 * Shapes Arabic contextual forms word-by-word and converts Arabic runs to visual LTR order
 * for pdf-lib while keeping Latin words, numbers, dates (2026-11-22), and acronyms (TGA, OK)
 * in exact LTR order without merging digits or reversing English.
 */
function shapeBidiForPdf(text: string): string {
  if (!ARABIC_CHAR_REGEX.test(text)) return text;

  // Normalize Arabic-Indic digits to standard digits so numbers never visually collide
  const normalized = text.replace(/[\u0660-\u0669]/g, (d) =>
    String(d.charCodeAt(0) - 0x0660)
  );

  const segments = normalized.split(ARABIC_RUN_REGEX).filter((s) => s.length > 0);
  const shapedSegments = segments.map((seg) => {
    if (ARABIC_CHAR_REGEX.test(seg)) {
      const words = seg.trim().split(/\s+/);
      const shapedWords = words.map((w) => {
        const reshaped = ArabicReshaper.convertArabic(w);
        return Array.from(reshaped).reverse().join('');
      });
      // Reverse word order within the Arabic run for visual LTR drawing
      const leadingSpace = seg.startsWith(' ') ? ' ' : '';
      const trailingSpace = seg.endsWith(' ') ? ' ' : '';
      return `${leadingSpace}${shapedWords.reverse().join(' ')}${trailingSpace}`;
    }
    return seg;
  });

  const firstNonSpace = normalized.trim()[0] ?? '';
  if (ARABIC_CHAR_REGEX.test(firstNonSpace)) {
    return shapedSegments.reverse().join('');
  }

  return shapedSegments.join('');
}

function sanitizeText(
  text: string | null | undefined,
  hasUnicodeFont: boolean
): string {
  const raw = stripUnsafeUnicode(text);
  if (!raw) return '-';
  if (hasUnicodeFont) return shapeBidiForPdf(raw);
  return raw.replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim() || '-';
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
    return safeChars.join('').trim() || '-';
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
  pdfDoc.setSubject('FT International Services — Official 4-Page Bilingual Umrah Journey Manifest');

  const fallbackRegularFont: PDFFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fallbackBoldFont: PDFFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  let regularFont: PDFFont = fallbackRegularFont;
  let boldFont: PDFFont = fallbackBoldFont;
  let hasUnicodeFont = false;

  const { semiBold: semiBoldBytes, bold: boldBytes } =
    await loadBundledArabicFonts(input.arabicFontBytes);
  if (semiBoldBytes) {
    try {
      pdfDoc.registerFontkit(fontkit);
      regularFont = await pdfDoc.embedFont(semiBoldBytes, { subset: false });
      boldFont = boldBytes
        ? await pdfDoc.embedFont(boldBytes, { subset: false })
        : regularFont;
      // Smoke-test embedded font before enabling Unicode mode
      regularFont.widthOfTextAtSize('A', 10);
      boldFont.widthOfTextAtSize('A', 10);
      hasUnicodeFont = true;
    } catch {
      regularFont = fallbackRegularFont;
      boldFont = fallbackBoldFont;
      hasUnicodeFont = false;
    }
  }

  const safeAddPage = (): PDFPage => {
    const p = pdfDoc.addPage(PageSizes.A4);
    const origDrawText = p.drawText.bind(p);
    p.drawText = ((text: string, options?: Parameters<PDFPage['drawText']>[1]) => {
      const font = options?.font ?? regularFont;
      const size = options?.size ?? 10;
      const safeStr = filterValidGlyphs(text, font, size);
      try {
        origDrawText(safeStr, options);
      } catch {
        const asciiFallback =
          stripUnsafeUnicode(text).replace(/[^\x20-\x7E]/g, '').trim() || '-';
        origDrawText(asciiFallback, {
          ...options,
          font: font === boldFont ? fallbackBoldFont : fallbackRegularFont,
        });
      }
    }) as PDFPage['drawText'];
    return p;
  };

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

  const saudiGreen = rgb(0, 0.424, 0.208); // #006C35
  const deepSlate = rgb(0.059, 0.09, 0.165); // #0F172A
  const mutedGray = rgb(0.35, 0.4, 0.48);
  const borderGray = rgb(0.8, 0.84, 0.88);
  const lightBg = rgb(0.95, 0.98, 0.96);
  const dangerRed = rgb(0.75, 0.12, 0.12);

  const margin = 32;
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

  const drawBilingualChrome = (
    page: PDFPage,
    pageNum: number,
    titleEn: string,
    titleAr: string
  ): number => {
    const { width, height } = page.getSize();
    const headerHeight = 76;

    page.drawRectangle({
      x: 0,
      y: height - headerHeight,
      width,
      height: headerHeight,
      color: saudiGreen,
    });

    const headerTop = hasUnicodeFont
      ? 'FT INTERNATIONAL SERVICES | شركة إف تي إنترناشونال سيرفيسز'
      : 'FT INTERNATIONAL SERVICES - UMRAH TRANSPORT';
    page.drawText(sanitizeText(headerTop, hasUnicodeFont), {
      x: margin,
      y: height - 24,
      size: 10.5,
      font: boldFont,
      color: rgb(1, 1, 1),
    });

    const pageLabel = hasUnicodeFont
      ? `PAGE ${pageNum}/4 | صفحة ${pageNum} من 4  -  ${titleEn} / ${titleAr}`
      : `PAGE ${pageNum}/4  -  ${titleEn}`;
    page.drawText(sanitizeText(pageLabel, hasUnicodeFont), {
      x: margin,
      y: height - 42,
      size: 9,
      font: regularFont,
      color: rgb(0.9, 0.98, 0.92),
    });

    const metaLine = hasUnicodeFont
      ? `الرقم الوطني الموحد: 7054629014 | TGA: ${input.company.tgaLicenseNumber} | Trip: ${input.manifestNumber} | تاريخ الإصدار: ${tripDate}`
      : `Unified No (CR): 7054629014 | TGA: ${input.company.tgaLicenseNumber} | Trip: ${input.manifestNumber} | Date: ${tripDate}`;
    page.drawText(sanitizeText(metaLine, hasUnicodeFont), {
      x: margin,
      y: height - 60,
      size: 7.5,
      font: regularFont,
      color: rgb(0.92, 0.97, 0.94),
    });

    page.drawImage(qrImage, {
      x: width - margin - 54,
      y: height - 65,
      width: 54,
      height: 54,
    });

    // Footer with Madinah Address
    page.drawLine({
      start: { x: margin, y: 38 },
      end: { x: width - margin, y: 38 },
      thickness: 0.75,
      color: borderGray,
    });
    page.drawText(
      'Abdul Mohsin Ibn Abdul Aziz Street 6500, Al Jumuah District, Madinah 42316, Saudi Arabia',
      {
        x: margin,
        y: 25,
        size: 7,
        font: regularFont,
        color: mutedGray,
      }
    );
    page.drawText(
      `SHA-256: ${sha256Hash.slice(0, 32)}... | Page ${pageNum}/4`,
      {
        x: margin,
        y: 14,
        size: 6.5,
        font: regularFont,
        color: mutedGray,
      }
    );

    return height - headerHeight - 16;
  };

  const drawSectionHeader = (page: PDFPage, y: number, title: string): number => {
    const contentWidth = page.getSize().width - margin * 2;
    page.drawRectangle({
      x: margin,
      y: y - 18,
      width: contentWidth,
      height: 18,
      color: lightBg,
      borderColor: borderGray,
      borderWidth: 0.8,
    });
    page.drawText(sanitizeText(title, hasUnicodeFont), {
      x: margin + 8,
      y: y - 13,
      size: 8.5,
      font: boldFont,
      color: saudiGreen,
    });
    return y - 28;
  };

  const drawFieldRow = (
    page: PDFPage,
    y: number,
    label: string,
    value: string | null | undefined
  ) => {
    page.drawText(sanitizeText(`${label}:`, hasUnicodeFont), {
      x: margin + 8,
      y,
      size: 8,
      font: boldFont,
      color: mutedGray,
    });
    page.drawText(sanitizeText(value, hasUnicodeFont), {
      x: margin + 175,
      y,
      size: 8.5,
      font: regularFont,
      color: deepSlate,
    });
  };

  // =========================================================================
  // PAGE 1 — ROAD TRANSPORT CONTRACT / عقد نقل على الطرق البرية
  // =========================================================================
  const page1 = safeAddPage();
  let y1 = drawBilingualChrome(
    page1,
    1,
    'ROAD TRANSPORT CONTRACT',
    'عقد نقل على الطرق البرية'
  );

  // Saudi TGA Article (39) & (40) Legal Preamble
  const preamble = hasUnicodeFont
    ? 'استناداً إلى المادتين (39) و(40) من اللائحة المنظمة لنشاط النقل المتخصص وتأجير وتوجيه الحافلات الصادرة عن الهيئة العامة للنقل (TGA) بالمملكة العربية السعودية، تم إبرام عقد النقل البري هذا بين شركة إف تي إنترناشونال سيرفيسز (الناقل) والعميل المذكور أدناه.'
    : 'Pursuant to Articles (39) and (40) of the Saudi Transport General Authority (TGA) Regulations for Specialized Passenger & Bus Transport, this Road Transport Contract is executed between FT International Services (Carrier) and the Customer below.';
  page1.drawText(sanitizeText(preamble, hasUnicodeFont), {
    x: margin + 4,
    y: y1,
    size: 8,
    font: regularFont,
    color: deepSlate,
    maxWidth: page1.getSize().width - margin * 2 - 8,
    lineHeight: 12,
  });
  y1 -= 38;

  y1 = drawSectionHeader(
    page1,
    y1,
    hasUnicodeFont
      ? 'JOURNEY DETAILS / بيانات الرحلة'
      : 'JOURNEY DETAILS'
  );
  drawFieldRow(page1, y1, hasUnicodeFont ? 'Customer / اسم العميل' : 'Customer Name', customerName);
  y1 -= 18;
  drawFieldRow(
    page1,
    y1,
    hasUnicodeFont ? 'Date & Time / تاريخ ووقت الرحلة' : 'Journey Date & Time',
    `${tripDate}  ${tripTime}`
  );
  y1 -= 18;
  drawFieldRow(page1, y1, hasUnicodeFont ? 'Pick-up / نقطة الانطلاق' : 'Pick-up Location', input.route.originCity);
  y1 -= 18;
  drawFieldRow(page1, y1, hasUnicodeFont ? 'Drop-off / نقطة الوصول' : 'Drop-off Location', input.route.destinationCity);
  y1 -= 18;
  drawFieldRow(
    page1,
    y1,
    hasUnicodeFont ? 'Passengers / عدد الركاب' : 'Total Passengers',
    `${passengers.length} ${passengers.length === 1 ? 'Passenger' : 'Passengers'}`
  );
  y1 -= 24;

  y1 = drawSectionHeader(
    page1,
    y1,
    hasUnicodeFont
      ? 'TERMS & CONDITIONS / بنود وشروط الاتفاق'
      : 'TERMS & CONDITIONS'
  );
  const clauses = [
    hasUnicodeFont
      ? '1. Scope of Service / نطاق الخدمة: يلتزم الناقل بتوفير مركبة مرخصة ومكيفة وسائق معتمد لنقل المعتمرين والركاب بأمان من نقطة الانطلاق إلى نقطة الوصول المحددة في هذا العقد.'
      : '1. Scope of Service: The Carrier agrees to provide a licensed, air-conditioned vehicle and certified driver to safely transport the approved Umrah passengers between the specified Pick-up and Drop-off locations.',
    hasUnicodeFont
      ? '2. Cancellation & Replacement / سياسة الإلغاء والاستبدال: في حال حدوث عطل فني طارئ يلتزم الناقل بتوفير مركبة بديلة مماثلة فوراً دون أي تكلفة إضافية على العميل.'
      : '2. Cancellation & Replacement Policy: In the event of any mechanical issue, the Carrier shall immediately dispatch an equivalent replacement vehicle at no extra cost to the Customer.',
    hasUnicodeFont
      ? '3. Regulatory Compliance / الالتزام بالاشتراطات النظامية: يخضع هذا العقد لأنظمة الهيئة العامة للنقل (TGA) ومنصة نسك، ويلتزم جميع الركاب بحمل وثائق الهوية والجوازات والتأشيرات السارية.'
      : '3. Regulatory Compliance: This contract is governed by Saudi TGA and Nusuk regulations. All passengers must carry valid passports, visas, or residency IDs at all checkpoints.',
  ];
  for (const c of clauses) {
    page1.drawText(sanitizeText(c, hasUnicodeFont), {
      x: margin + 6,
      y: y1,
      size: 8,
      font: regularFont,
      color: deepSlate,
      maxWidth: page1.getSize().width - margin * 2 - 12,
      lineHeight: 12,
    });
    y1 -= 36;
  }

  y1 -= 12;
  y1 = drawSectionHeader(
    page1,
    y1,
    hasUnicodeFont
      ? 'ACKNOWLEDGEMENT & APPROVAL / اعتمادات الأطراف والتوقيع'
      : 'ACKNOWLEDGEMENT & APPROVAL'
  );
  const sigLabels = [
    hasUnicodeFont ? 'CUSTOMER / اعتماد العميل' : 'CUSTOMER SIGNATURE',
    hasUnicodeFont ? 'CARRIER / اعتماد الناقل' : 'CARRIER APPROVAL',
    hasUnicodeFont ? 'COMPANY STAMP / ختم الشركة' : 'COMPANY STAMP',
  ];
  sigLabels.forEach((lbl, idx) => {
    const x = margin + 8 + idx * 175;
    page1.drawText(sanitizeText(lbl, hasUnicodeFont), {
      x,
      y: y1 - 6,
      size: 8,
      font: boldFont,
      color: mutedGray,
    });
    page1.drawRectangle({
      x,
      y: y1 - 68,
      width: 160,
      height: 54,
      borderColor: borderGray,
      borderWidth: 0.75,
    });
  });
  if (signatureImage) {
    page1.drawImage(signatureImage, {
      x: margin + 190,
      y: y1 - 62,
      width: 120,
      height: 42,
    });
  }

  // =========================================================================
  // PAGE 2 — DRIVER & VEHICLE / بيانات السائق والمركبة والرحلة
  // =========================================================================
  const page2 = safeAddPage();
  let y2 = drawBilingualChrome(
    page2,
    2,
    'DRIVER & VEHICLE DETAILS',
    'بيانات السائق والمركبة والرحلة'
  );

  y2 = drawSectionHeader(
    page2,
    y2,
    hasUnicodeFont ? 'DRIVER INFORMATION / بيانات السائق' : 'DRIVER INFORMATION'
  );
  drawFieldRow(page2, y2, hasUnicodeFont ? 'Driver Name / اسم السائق' : 'Driver Name', input.driver.fullNameEn);
  y2 -= 20;
  drawFieldRow(page2, y2, hasUnicodeFont ? 'Mobile / رقم الجوال' : 'Mobile Number', input.driver.mobileNumber || '-');
  y2 -= 20;
  drawFieldRow(page2, y2, hasUnicodeFont ? 'Iqama / ID / رقم الهوية' : 'Iqama / ID No.', input.driver.identityNumber);
  y2 -= 20;
  drawFieldRow(
    page2,
    y2,
    hasUnicodeFont ? 'Driver Card / رقم بطاقة السائق' : 'Driver Card No.',
    input.driver.driverCardNumber || input.driver.licenseNumber
  );
  y2 -= 28;

  y2 = drawSectionHeader(
    page2,
    y2,
    hasUnicodeFont ? 'VEHICLE INFORMATION / بيانات المركبة' : 'VEHICLE INFORMATION'
  );
  drawFieldRow(page2, y2, hasUnicodeFont ? 'Vehicle Plate / رقم اللوحة' : 'Vehicle Plate', input.vehicle.plateNumberEn);
  y2 -= 20;
  drawFieldRow(
    page2,
    y2,
    hasUnicodeFont ? 'Vehicle Model / طراز المركبة' : 'Vehicle Model',
    input.vehicle.vehicleModel || input.vehicle.plateType || 'Hyundai Staria'
  );
  y2 -= 20;
  drawFieldRow(
    page2,
    y2,
    hasUnicodeFont ? 'Operating Card / بطاقة التشغيل' : 'Operating Card No.',
    input.vehicle.operatingCardNumber || input.cargo.sealNumber || '-'
  );
  y2 -= 28;

  y2 = drawSectionHeader(
    page2,
    y2,
    hasUnicodeFont ? 'ROUTE & NOTES / مسار الرحلة والملاحظات' : 'ROUTE & NOTES'
  );
  drawFieldRow(
    page2,
    y2,
    hasUnicodeFont ? 'Route / مسار الرحلة' : 'Route',
    `${input.route.originCity} -> ${input.route.destinationCity}`
  );
  y2 -= 20;
  drawFieldRow(
    page2,
    y2,
    hasUnicodeFont ? 'Checkpoint / نقطة التفتيش' : 'Checkpoint / Miqat',
    input.route.borderCrossing || 'Direct Transfer'
  );
  y2 -= 20;
  drawFieldRow(
    page2,
    y2,
    hasUnicodeFont ? 'Date & Time / التاريخ والوقت' : 'Date & Time',
    `${tripDate}  ${tripTime}`
  );
  y2 -= 20;
  drawFieldRow(page2, y2, hasUnicodeFont ? 'Notes / ملاحظات' : 'Notes', input.trip?.notes || 'None');
  y2 -= 36;

  // Checkpoint Security Notice Box
  page2.drawRectangle({
    x: margin,
    y: y2 - 48,
    width: page2.getSize().width - margin * 2,
    height: 52,
    color: rgb(1, 0.97, 0.92),
    borderColor: rgb(0.85, 0.55, 0.1),
    borderWidth: 1,
  });
  const notice = hasUnicodeFont
    ? 'تنبيه أمني وتشغيلي: يجب مطابقة بيانات الركاب المذكورين أعلاه مع وثائق إثبات الهوية والجوازات الرسمية عند نقاط التفتيش وأمن الطرق بالمملكة العربية السعودية.'
    : 'SECURITY & CHECKPOINT NOTICE: All listed passenger records must match official passports, Umrah visas, or IDs at Saudi TGA and Highway Security checkpoints.';
  page2.drawText(sanitizeText(notice, hasUnicodeFont), {
    x: margin + 10,
    y: y2 - 14,
    size: 8,
    font: boldFont,
    color: rgb(0.55, 0.3, 0.05),
    maxWidth: page2.getSize().width - margin * 2 - 20,
    lineHeight: 12,
  });

  // =========================================================================
  // PAGE 3 — PASSENGER MANIFEST / قائمة الركاب المعتمدة (45-row bordered table)
  // =========================================================================
  const page3 = safeAddPage();
  let y3 = drawBilingualChrome(
    page3,
    3,
    'PASSENGER MANIFEST',
    'قائمة الركاب المعتمدة'
  );

  y3 = drawSectionHeader(
    page3,
    y3,
    `PASSENGER MANIFEST - TOTAL: ${passengers.length} ${passengers.length === 1 ? 'PASSENGER' : 'PASSENGERS'} (45-ROW OFFICIAL FORM)`
  );

  const colX = [margin + 4, margin + 28, margin + 235, margin + 350, margin + 445];
  page3.drawRectangle({
    x: margin,
    y: y3 - 15,
    width: page3.getSize().width - margin * 2,
    height: 17,
    color: saudiGreen,
  });
  const pHeaders = hasUnicodeFont
    ? ['#', 'FULL NAME / الاسم الكامل', 'PASSPORT / الجواز', 'NATIONALITY / الجنسية', 'VISA / التأشيرة']
    : ['#', 'FULL NAME', 'PASSPORT NO.', 'NATIONALITY', 'VISA TYPE'];
  pHeaders.forEach((h, idx) => {
    page3.drawText(sanitizeText(h, hasUnicodeFont), {
      x: colX[idx],
      y: y3 - 11,
      size: 7,
      font: boldFont,
      color: rgb(1, 1, 1),
    });
  });
  y3 -= 28;

  const rowHeight = 13.8;
  for (let idx = 0; idx < 45; idx++) {
    const p = passengers[idx];
    page3.drawRectangle({
      x: margin,
      y: y3 - 3,
      width: page3.getSize().width - margin * 2,
      height: rowHeight,
      color: idx % 2 === 1 ? lightBg : rgb(1, 1, 1),
      borderColor: borderGray,
      borderWidth: 0.4,
    });
    page3.drawText(String(idx + 1), {
      x: colX[0],
      y: y3,
      size: 7.5,
      font: boldFont,
      color: mutedGray,
    });
    if (p) {
      page3.drawText(sanitizeText(p.fullName, hasUnicodeFont).slice(0, 34), {
        x: colX[1],
        y: y3,
        size: 7.5,
        font: regularFont,
        color: deepSlate,
      });
      page3.drawText(sanitizeText(p.passportNo, hasUnicodeFont).slice(0, 18), {
        x: colX[2],
        y: y3,
        size: 7.5,
        font: regularFont,
        color: deepSlate,
      });
      page3.drawText(sanitizeText(p.nationality, hasUnicodeFont).slice(0, 16), {
        x: colX[3],
        y: y3,
        size: 7.5,
        font: regularFont,
        color: deepSlate,
      });
      page3.drawText(sanitizeText(p.visaType || 'UMRAH', hasUnicodeFont).slice(0, 14), {
        x: colX[4],
        y: y3,
        size: 7.5,
        font: regularFont,
        color: deepSlate,
      });
    }
    y3 -= rowHeight;
  }

  // =========================================================================
  // PAGE 4 — DAILY VEHICLE INSPECTION LOG / سجل الفحص اليومي للمركبة
  // =========================================================================
  const page4 = safeAddPage();
  let y4 = drawBilingualChrome(
    page4,
    4,
    'DAILY VEHICLE INSPECTION LOG',
    'سجل الفحص اليومي للمركبة'
  );

  // Compact Header Info Bar
  page4.drawText(
    sanitizeText(
      `Driver: ${input.driver.fullNameEn} | Plate: ${input.vehicle.plateNumberEn} | Date: ${tripDate} | Time: ${tripTime}`,
      hasUnicodeFont
    ),
    {
      x: margin + 4,
      y: y4,
      size: 8.5,
      font: boldFont,
      color: deepSlate,
    }
  );
  y4 -= 18;

  let itemCounter = 1;
  for (const group of INSPECTION_GROUPS) {
    y4 = drawSectionHeader(
      page4,
      y4,
      hasUnicodeFont ? `${group.titleEn} / ${group.titleAr}` : group.titleEn
    );
    for (const item of group.items) {
      const isOk = checklist[item.key];
      page4.drawRectangle({
        x: margin,
        y: y4 - 4,
        width: page4.getSize().width - margin * 2,
        height: 19,
        color: itemCounter % 2 === 0 ? lightBg : rgb(1, 1, 1),
        borderColor: borderGray,
        borderWidth: 0.4,
      });
      page4.drawText(String(itemCounter), {
        x: margin + 8,
        y: y4 + 1,
        size: 8,
        font: boldFont,
        color: mutedGray,
      });
      const label = hasUnicodeFont ? `${item.en} / ${item.ar}` : item.en;
      page4.drawText(sanitizeText(label, hasUnicodeFont), {
        x: margin + 32,
        y: y4 + 1,
        size: 8,
        font: regularFont,
        color: deepSlate,
      });
      const statusText = isOk
        ? hasUnicodeFont
          ? 'سليم (OK)'
          : 'OK'
        : hasUnicodeFont
          ? 'غير سليم (Defect)'
          : 'DEFECT';
      page4.drawText(sanitizeText(statusText, hasUnicodeFont), {
        x: margin + 410,
        y: y4 + 1,
        size: 8,
        font: boldFont,
        color: isOk ? saudiGreen : dangerRed,
      });
      itemCounter += 1;
      y4 -= 19;
    }
    y4 -= 8;
  }

  y4 -= 6;
  y4 = drawSectionHeader(
    page4,
    y4,
    hasUnicodeFont
      ? 'DRIVER DECLARATION & COMPANY APPROVAL / إقرار السائق واعتماد الشركة'
      : 'DRIVER DECLARATION & COMPANY APPROVAL'
  );
  page4.drawText(
    sanitizeText(
      `Driver Declaration: ${input.driver.fullNameEn}`,
      hasUnicodeFont
    ),
    { x: margin + 8, y: y4 - 4, size: 8, font: boldFont, color: deepSlate }
  );
  page4.drawText('Company Approval: FT International Services', {
    x: margin + 280,
    y: y4 - 4,
    size: 8,
    font: boldFont,
    color: deepSlate,
  });
  if (signatureImage) {
    page4.drawImage(signatureImage, {
      x: margin + 8,
      y: y4 - 52,
      width: 120,
      height: 40,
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
