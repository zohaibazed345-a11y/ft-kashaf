import { inflateSync } from 'node:zlib';

export interface ExtractedPassenger {
  fullName: string;
  passportNo: string;
  nationality: string;
  visaType: string;
}

export interface ExtractedTripMetadata {
  customerName?: string;
  originCity?: string;
  destinationCity?: string;
  tripDate?: string;
  tripTime?: string;
}

export interface ExtractionResult {
  passengers: ExtractedPassenger[];
  extractedTrip: ExtractedTripMetadata;
  method: string;
}

const ISO_NATIONALITY_MAP: Record<string, string> = {
  TJK: 'Tajikistan',
  UZB: 'Uzbekistan',
  KAZ: 'Kazakhstan',
  KGZ: 'Kyrgyzstan',
  TKM: 'Turkmenistan',
  AZE: 'Azerbaijan',
  PAK: 'Pakistan',
  IND: 'India',
  IDN: 'Indonesia',
  MYS: 'Malaysia',
  TUR: 'Turkey',
  EGY: 'Egypt',
  BGD: 'Bangladesh',
  MAR: 'Morocco',
  DZA: 'Algeria',
  JOR: 'Jordan',
  YEM: 'Yemen',
  SDN: 'Sudan',
  NGA: 'Nigeria',
  GBR: 'United Kingdom',
  USA: 'USA',
  CAN: 'Canada',
  SAU: 'Saudi Arabia',
  ARE: 'UAE',
  KWT: 'Kuwait',
  QAT: 'Qatar',
  BHR: 'Bahrain',
  OMN: 'Oman',
  AFG: 'Afghanistan',
  RUS: 'Russia',
  FRA: 'France',
  DEU: 'Germany',
  AUS: 'Australia',
  PHL: 'Philippines',
  LKA: 'Sri Lanka',
  NPL: 'Nepal',
  TUN: 'Tunisia',
  IRQ: 'Iraq',
  SYR: 'Syria',
  LBN: 'Lebanon',
  PSE: 'Palestine',
  SOM: 'Somalia',
  ZAF: 'South Africa',
};

const KNOWN_NATIONALITIES = [
  'Tajikistan',
  'Tajik',
  'Uzbekistan',
  'Uzbek',
  'Kazakhstan',
  'Kyrgyzstan',
  'Turkmenistan',
  'Azerbaijan',
  'Pakistan',
  'Pakistani',
  'India',
  'Indian',
  'Indonesia',
  'Indonesian',
  'Egypt',
  'Egyptian',
  'Bangladesh',
  'Bangladeshi',
  'Turkey',
  'Turkish',
  'Malaysia',
  'Malaysian',
  'Morocco',
  'Moroccan',
  'Algeria',
  'Algerian',
  'Jordan',
  'Jordanian',
  'Yemen',
  'Yemeni',
  'Sudan',
  'Sudanese',
  'Nigeria',
  'Nigerian',
  'Afghanistan',
  'Russia',
  'Russian',
  'United Kingdom',
  'British',
  'UK',
  'USA',
  'American',
  'Canada',
  'Canadian',
  'Saudi Arabia',
  'Saudi',
  'UAE',
  'Kuwait',
  'Qatar',
  'Bahrain',
  'Oman',
  'Tunisia',
  'Iraq',
  'Syria',
  'Lebanon',
  'Palestine',
  'Somalia',
  'South Africa',
  'France',
  'Germany',
  'Australia',
  'Philippines',
  'Sri Lanka',
  'Nepal',
];

const VISA_TYPES = [
  'TOURIST VISIT',
  'FAMILY VISIT',
  'PERSONAL VISIT',
  'BUSINESS',
  'TOURIST',
  'UMRAH',
  'HAJJ',
  'TRANSIT',
  'MEDICAL',
  'WORK',
  'EMPLOYMENT',
  'COMMERCIAL',
  'VISIT',
  'RESIDENT',
  'IQAMA',
];

export function normalizeNationality(raw: string | null | undefined): string {
  const cleaned = sanitizeCleanText(raw);
  if (!cleaned || cleaned === '-') return '';
  const upper = cleaned.toUpperCase();
  if (ISO_NATIONALITY_MAP[upper]) return ISO_NATIONALITY_MAP[upper];
  return cleaned;
}

const FAKE_PASSPORT_RE =
  /^(0{5,}|1{5,}|2{5,}|9{5,}|X{5,}|A{5,}|12345\d*|ABCDEF\d*|SAMPLE\d*|TEST\d*|UNKNOWN|UNREADABLE|ILLEGIBLE|NONE|NULL)$/i;

const PLACEHOLDER_NAME_RE =
  /^(passenger\s*\d*|unknown(\s+passenger)?|unreadable|illegible|not\s+clear|blurry|john\s+doe|jane\s+doe|sample(\s+name)?|test(\s+user|\s+passenger)?|example|null|undefined|none|n\/?a|img[\s_\-]?\d*|dsc[\s_\-]?\d*|pxl[\s_\-]?\d*|whatsapp\s+image.*|screenshot.*|scan[\s_\-]?\d*|document[\s_\-]?\d*)$/i;

export function normalizePassportNo(raw: string | null | undefined): string {
  const cleaned = sanitizeCleanText(raw).toUpperCase().replace(/[\s\-<]+/g, '');
  if (!cleaned || cleaned === '-') return '-';
  if (FAKE_PASSPORT_RE.test(cleaned)) return '-';
  if (cleaned.length >= 5 && cleaned.length <= 12 && /[0-9]/.test(cleaned) && /^[A-Z0-9]+$/.test(cleaned)) {
    return cleaned;
  }
  return '-';
}

export function isValidPassportNo(val: string): boolean {
  return normalizePassportNo(val) !== '-';
}

const PDF_SYNTAX_PATTERN =
  /(\/Type|\/Font|\/Page|\/Filter|FlateDecode|endobj|endstream|xref|trailer|startxref|BT\s|ET\s|\bTf\b|\bTd\b|\bTj\b|\bTJ\b)/i;

/**
 * Strips control characters, replacement characters, and stray binary noise.
 */
export function sanitizeCleanText(input: string | null | undefined): string {
  if (!input) return '';
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD]/g, '')
    .replace(/[—–]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Rejects binary/mojibake/PDF-syntax garbage strings.
 */
export function isLikelyGarbageText(text: string): boolean {
  if (!text) return true;
  if (text.includes('\uFFFD')) return true;
  if (PDF_SYNTAX_PATTERN.test(text)) return true;

  // Reject if too many non-alphanumeric symbols
  const nonSpace = text.replace(/\s+/g, '');
  if (nonSpace.length === 0) return true;
  const validChars = nonSpace.match(/[A-Za-z0-9\u0600-\u06FF.,\-/()' ]/g)?.length ?? 0;
  return validChars / nonSpace.length < 0.78;
}

export function isValidHumanName(val: string): boolean {
  const cleaned = sanitizeCleanText(val);
  if (cleaned.length < 3 || cleaned.length > 80) return false;
  if (cleaned.includes('<<<')) return false;
  if (PLACEHOLDER_NAME_RE.test(cleaned)) return false;
  if (isLikelyGarbageText(cleaned)) return false;
  // Must contain at least 3 alphabetic characters and mostly letters/spaces
  const letters = cleaned.match(/[A-Za-z\u0600-\u06FF]/g)?.length ?? 0;
  if (letters < 3) return false;
  const digits = cleaned.match(/[0-9]/g)?.length ?? 0;
  if (digits > 2) return false;
  return true;
}

/**
 * Strict programmatic anti-hallucination guard: a passenger record may ONLY
 * auto-enter the driver form if it has both a real, non-placeholder human name
 * AND a valid, legible passport/ID number (never '-' or fabricated).
 */
export function isVerifiedExtractedPassenger(p: ExtractedPassenger): boolean {
  if (!p) return false;
  if (!isValidHumanName(p.fullName)) return false;
  if (!isValidPassportNo(p.passportNo)) return false;
  if (p.nationality && p.nationality !== '-' && isLikelyGarbageText(p.nationality)) {
    return false;
  }
  return true;
}

/**
 * Extracts readable text from a PDF buffer using Node's built-in zlib.
 * Filters out binary/mojibake chunks so scanned PDFs cleanly return empty text.
 */
export function extractTextFromPdfBuffer(buffer: Buffer): string {
  const raw = buffer.toString('latin1');
  const chunks: string[] = [];

  const extractPdfStringOps = (content: string) => {
    const parenRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
    let match: RegExpExecArray | null;
    while ((match = parenRegex.exec(content)) !== null) {
      const cleaned = sanitizeCleanText(
        match[1]
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '\r')
          .replace(/\\t/g, '\t')
          .replace(/\\\(/g, '(')
          .replace(/\\\)/g, ')')
          .replace(/\\\\/g, '\\')
      );
      if (cleaned.length >= 2 && !isLikelyGarbageText(cleaned)) {
        chunks.push(cleaned);
      }
    }
  };

  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let streamMatch: RegExpExecArray | null;
  while ((streamMatch = streamRegex.exec(raw)) !== null) {
    const streamData = Buffer.from(streamMatch[1], 'latin1');
    try {
      const inflated = inflateSync(streamData).toString('utf8');
      extractPdfStringOps(inflated);
    } catch {
      extractPdfStringOps(streamMatch[1]);
    }
  }

  if (chunks.length === 0) {
    extractPdfStringOps(raw);
  }

  return chunks.join('\n');
}

function extractFromMrz(text: string): { passportNo?: string; nationality?: string } {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, '').toUpperCase());
  for (const line of lines) {
    // Standard TD3 MRZ Line 2: 9-char passport + 1 check digit + 3-letter nationality + 6-digit DOB
    const m2 = line.match(/^([A-Z0-9<]{9})[0-9<]([A-Z]{3})\d{6}/);
    if (m2) {
      const passportNo = normalizePassportNo(m2[1]);
      const nationality = ISO_NATIONALITY_MAP[m2[2]] ?? '';
      return {
        ...(passportNo !== '-' ? { passportNo } : {}),
        ...(nationality ? { nationality } : {}),
      };
    }
  }
  const m1 = text.match(/P<[A-Z]{0,1}([A-Z]{3})/i);
  if (m1?.[1]) {
    const mapped = ISO_NATIONALITY_MAP[m1[1].toUpperCase()];
    if (mapped) return { nationality: mapped };
  }
  return {};
}

const UNRELATED_NAT_LINE_RE =
  /(kingdom\s+of\s+saudi|ministry\s+of|embassy|consulate|issuing\s+(office|authority|place)|sponsor|agency|hotel|address|madinah|makkah|jeddah|riyadh)/i;

function detectNationality(text: string): string {
  // 1. Explicit passenger nationality label
  const labelMatch = text.match(/(?:Nationality|Citizen|الجنسية)\s*[:\-]?\s*([A-Za-z][A-Za-z ]{1,28})/i);
  if (labelMatch?.[1]) {
    const norm = normalizeNationality(labelMatch[1]);
    if (norm) return norm;
  }
  // 2. MRZ nationality code (most reliable on passports)
  const mrz = extractFromMrz(text);
  if (mrz.nationality) return mrz.nationality;

  // 3. Scan only non-boilerplate lines so Saudi visa headers/sponsor/hotel lines don't pollute nationality
  const filteredLines = text
    .split(/\r?\n/)
    .filter((l) => !UNRELATED_NAT_LINE_RE.test(l))
    .join('\n');
  const lower = filteredLines.toLowerCase();
  for (const nat of KNOWN_NATIONALITIES) {
    if (nat.toLowerCase() === 'saudi' || nat.toLowerCase() === 'saudi arabia') continue;
    if (new RegExp(`\\b${nat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lower)) {
      return nat;
    }
  }
  for (const [iso, country] of Object.entries(ISO_NATIONALITY_MAP)) {
    if (iso === 'SAU') continue;
    if (new RegExp(`\\b${iso}\\b`).test(filteredLines)) {
      return country;
    }
  }
  return '';
}

function detectVisaType(text: string): string {
  const upper = text.toUpperCase();
  for (const v of VISA_TYPES) {
    if (upper.includes(v)) return v;
  }
  return '';
}

function detectHub(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (lower.includes('jeddah') || lower.includes('kaia') || lower.includes('جدة')) {
    return 'Jeddah - KAIA Airport';
  }
  if (lower.includes('makkah') || lower.includes('mecca') || lower.includes('مكة')) {
    return 'Makkah - Haram & Hotels';
  }
  if (lower.includes('madinah') || lower.includes('medina') || lower.includes('المدينة')) {
    return 'Madinah - Prophet Mosque & Hotels';
  }
  if (lower.includes('taif') || lower.includes('الطائف')) {
    return 'Taif - Miqat Qarn Al-Manazil';
  }
  return undefined;
}

/**
 * Extracts a single passenger from a labeled Umrah/Visit Visa or Passport document.
 */
function tryExtractSingleVisaDocument(lines: string[], fullText: string): ExtractedPassenger | null {
  let fullName = '';
  let surname = '';
  let givenNames = '';
  let passportNo = '';
  let nationality = '';
  let visaType = detectVisaType(fullText);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const nextLine = lines[i + 1] ?? '';

    if (!fullName && /^(full\s*name|name|passenger\s*name|holder\s*name|الاسم)\s*[:\-]/i.test(line)) {
      const val = sanitizeCleanText(line.split(/[:\-]/).slice(1).join(' '));
      if (isValidHumanName(val)) fullName = val;
      else if (isValidHumanName(nextLine)) fullName = sanitizeCleanText(nextLine);
    }

    if (!surname && /^(surname|last\s*name|family\s*name)\s*[:\-]/i.test(line)) {
      const val = sanitizeCleanText(line.split(/[:\-]/).slice(1).join(' '));
      if (val.length >= 2 && !isLikelyGarbageText(val)) surname = val;
    }

    if (!givenNames && /^(given\s*names?|first\s*name)\s*[:\-]/i.test(line)) {
      const val = sanitizeCleanText(line.split(/[:\-]/).slice(1).join(' '));
      if (val.length >= 2 && !isLikelyGarbageText(val)) givenNames = val;
    }

    if (!passportNo && /(passport\s*(no|number|#)?|document\s*no|رقم\s*الجواز)\s*[:\-]/i.test(line)) {
      const val = sanitizeCleanText(line.split(/[:\-]/).slice(1).join(' '));
      const candidates = val.match(/\b([A-Z]{1,4}[\s-]?\d{4,9}|[A-Z0-9]{5,12})\b/gi) ?? [];
      const hit = candidates.find((c) => isValidPassportNo(c));
      if (hit) {
        passportNo = normalizePassportNo(hit);
      } else {
        const nextCandidates = nextLine.match(/\b([A-Z]{1,4}[\s-]?\d{4,9}|[A-Z0-9]{5,12})\b/gi) ?? [];
        const hitNext = nextCandidates.find((c) => isValidPassportNo(c));
        if (hitNext) passportNo = normalizePassportNo(hitNext);
      }
    }

    if (!nationality && /^nationality\s*[:\-]/i.test(line)) {
      const val = sanitizeCleanText(line.split(/[:\-]/).slice(1).join(' '));
      if (val.length >= 2 && !isLikelyGarbageText(val)) nationality = val;
    }

    if (/^visa\s*type\s*[:\-]/i.test(line)) {
      const val = sanitizeCleanText(line.split(/[:\-]/).slice(1).join(' '));
      if (val.length >= 2) visaType = detectVisaType(val) || val.toUpperCase();
    }
  }

  if (!fullName && (givenNames || surname)) {
    const combined = sanitizeCleanText(`${givenNames} ${surname}`);
    if (isValidHumanName(combined)) fullName = combined;
  }

  // Fallback name, passport, and nationality via MRZ
  const mrz = extractFromMrz(fullText);
  if (!fullName) {
    const mrzNameMatch = fullText.match(/P<[A-Z]{3}([A-Z<]{4,39})/i);
    if (mrzNameMatch) {
      const mrzRawName = mrzNameMatch[1]
        .replace(/<<+/g, ' ')
        .replace(/<+/g, ' ')
        .trim();
      if (isValidHumanName(mrzRawName)) {
        fullName = sanitizeCleanText(mrzRawName);
      }
    }
  }
  if (!passportNo && mrz.passportNo) {
    passportNo = mrz.passportNo;
  }
  if (!nationality && mrz.nationality) {
    nationality = mrz.nationality;
  }

  // Fallback passport match anywhere in document if name was found
  if (fullName && !passportNo) {
    const anyCandidates = fullText.match(/\b([A-Z]{1,3}[\s-]?\d{4,9}|[A-Z0-9]{5,12})\b/gi) ?? [];
    const hitAny = anyCandidates.find((c) => isValidPassportNo(c));
    if (hitAny) {
      passportNo = normalizePassportNo(hitAny);
    }
  }

  if (fullName) {
    const finalNationality = normalizeNationality(nationality || detectNationality(fullText)) || '-';
    const isExplicitVisa =
      /\b(visa\s*type|visa\s*no|visa\s*number|entry\s*visa|umrah\s*visa|tourist\s*visa|visit\s*visa|hajj\s*visa|تأشيرة)\b/i.test(
        fullText
      );
    const finalVisaType =
      isExplicitVisa && visaType
        ? visaType
        : visaType || classifyPassportVisaType(finalNationality, fullText);
    return {
      fullName,
      passportNo: passportNo && passportNo !== '-' ? passportNo : '-',
      nationality: finalNationality,
      visaType: finalVisaType,
    };
  }

  return null;
}

/**
 * Strict deterministic parser for passenger lists & trip metadata from text/PDF/OCR output.
 */
export function parsePassengersAndTripFromText(text: string): {
  passengers: ExtractedPassenger[];
  extractedTrip: ExtractedTripMetadata;
} {
  const lines = text
    .split(/\r?\n/)
    .map((l) => sanitizeCleanText(l))
    .filter((l) => l.length >= 3 && !isLikelyGarbageText(l));

  const extractedTrip: ExtractedTripMetadata = {};
  const passengers: ExtractedPassenger[] = [];
  const seenPassports = new Set<string>();

  const cleanFullText = lines.join('\n');

  const dateMatch = cleanFullText.match(/\b(20\d{2}-\d{2}-\d{2}|\d{2}\/\d{2}\/20\d{2})\b/);
  if (dateMatch) extractedTrip.tripDate = dateMatch[1];

  const timeMatch = cleanFullText.match(/\b([01]?\d|2[0-3]):[0-5]\d\b/);
  if (timeMatch) extractedTrip.tripTime = timeMatch[0];

  for (const line of lines) {
    const lower = line.toLowerCase();
    if (!extractedTrip.customerName && /(customer|group|agency|company|المجموعة|العميل)\s*[:\-]/i.test(line)) {
      const val = sanitizeCleanText(line.split(/[:\-]/).slice(1).join(' '));
      if (val.length >= 2 && !isLikelyGarbageText(val)) extractedTrip.customerName = val.slice(0, 120);
      continue;
    }
    if (!extractedTrip.originCity && /(origin|from|pickup|من|الانطلاق)\s*[:\-]/i.test(line)) {
      extractedTrip.originCity = detectHub(line) ?? sanitizeCleanText(line.split(/[:\-]/).slice(1).join(' '));
      continue;
    }
    if (!extractedTrip.destinationCity && /(destination|to|dropoff|إلى|الوصول)\s*[:\-]/i.test(line)) {
      extractedTrip.destinationCity = detectHub(line) ?? sanitizeCleanText(line.split(/[:\-]/).slice(1).join(' '));
      continue;
    }

    if (
      lower.includes('full name') &&
      (lower.includes('passport') || lower.includes('nationality'))
    ) {
      continue;
    }

    // 1. Delimited row (comma, tab, pipe) — MUST have a valid human name AND valid passport
    if (/[,\t|]/.test(line)) {
      const parts = line
        .split(/[,\t|]+/)
        .map((p) => sanitizeCleanText(p.replace(/^\d+[.)]\s*/, '')))
        .filter(Boolean);
      if (parts.length >= 2) {
        let passportCell = '';
        let passportCandidate = '';
        for (const p of parts) {
          const stripped = p.replace(/^(passport\s*(no|number|#)?|document\s*no|رقم\s*الجواز)\s*[:\-]?\s*/i, '').trim();
          if (isValidPassportNo(stripped)) {
            passportCell = p;
            passportCandidate = stripped;
            break;
          }
        }
        const nameCandidate = parts.find(
          (p) => p !== passportCell && isValidHumanName(p)
        );
        if (
          nameCandidate &&
          passportCandidate
        ) {
          const normPassport = normalizePassportNo(passportCandidate);
          if (normPassport !== '-' && !seenPassports.has(normPassport)) {
            seenPassports.add(normPassport);
            const rawNatCell = parts[2]
              ? parts[2].replace(/^(nationality|citizen|الجنسية)\s*[:\-]?\s*/i, '').trim()
              : '';
            const rawNat = rawNatCell && !isLikelyGarbageText(rawNatCell)
              ? detectNationality(rawNatCell) || rawNatCell
              : detectNationality(line);
            const rawVisa = parts[3] ? detectVisaType(parts[3]) || sanitizeCleanText(parts[3]).toUpperCase() : detectVisaType(line);
            const normNat = normalizeNationality(rawNat);
            const finalVisa =
              rawVisa || (normNat ? classifyPassportVisaType(normNat, line) : '-');
            passengers.push({
              fullName: nameCandidate,
              passportNo: normPassport,
              nationality: normNat || '-',
              visaType: finalVisa || '-',
            });
          }
        }
        continue;
      }
    }

    // 2. Freeform line containing a valid passport number + valid human name
    // Skip single-document labeled metadata lines (handled by tryExtractSingleVisaDocument)
    if (/^(passport\s*(no|number|#)?|document\s*no|visa\s*(no|number|type)?|nationality|citizen|رقم\s*الجواز|الجنسية)\s*[:\-]/i.test(line)) {
      continue;
    }
    const passportCandidates = line.match(/\b([A-Z]{1,4}[\s-]?\d{4,9}|[A-Z0-9]{5,12})\b/gi) ?? [];
    const matchedRawPassport = passportCandidates.find((tok) => isValidPassportNo(tok));
    if (matchedRawPassport) {
      const passportNo = normalizePassportNo(matchedRawPassport);
      if (passportNo === '-' || seenPassports.has(passportNo)) continue;

      const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const withoutPassport = line
        .replace(new RegExp(escapeRe(matchedRawPassport), 'i'), '')
        .replace(/^\d+[.)\-\s]+/, '')
        .trim();
      const nationality = normalizeNationality(detectNationality(withoutPassport));
      const visaType = detectVisaType(withoutPassport);
      let cleanedName = withoutPassport;
      if (nationality) {
        cleanedName = cleanedName.replace(new RegExp(`\\b${escapeRe(nationality)}\\b`, 'ig'), '');
      }
      if (visaType) {
        cleanedName = cleanedName.replace(new RegExp(`\\b${escapeRe(visaType)}\\b`, 'ig'), '');
      }
      const fullName = sanitizeCleanText(cleanedName.replace(/[\-|,:]+/g, ' '));

      if (isValidHumanName(fullName)) {
        seenPassports.add(passportNo);
        const finalVisa =
          visaType || (nationality ? classifyPassportVisaType(nationality, line) : '-');
        passengers.push({
          fullName,
          passportNo,
          nationality: nationality || '-',
          visaType: finalVisa || '-',
        });
      }
    }

    if (passengers.length >= 45) break;
  }

  // 3. Single Visa / Passport Document fallback (when no table rows matched)
  if (passengers.length === 0) {
    const single = tryExtractSingleVisaDocument(lines, text);
    if (single) {
      passengers.push(single);
    }
  }

  return {
    passengers: passengers.slice(0, 45),
    extractedTrip,
  };
}

/**
 * Determines whether an extracted passenger row has missing, invalid, or
 * conflicting fields that warrant a targeted second-pass verification.
 */
export function needsReverification(
  passenger: ExtractedPassenger,
  rawContext?: string
): boolean {
  const nameWeak =
    !passenger.fullName ||
    passenger.fullName.trim().length < 3 ||
    /^passenger\s*\d*$/i.test(passenger.fullName.trim());
  const passportMissingOrInvalid =
    !passenger.passportNo ||
    passenger.passportNo === '-' ||
    !isValidPassportNo(passenger.passportNo);
  const nationalityMissing =
    !passenger.nationality || passenger.nationality.trim() === '' || passenger.nationality === '-';
  const visaMissing =
    !passenger.visaType || passenger.visaType.trim() === '' || passenger.visaType === '-';

  if (nameWeak || passportMissingOrInvalid || nationalityMissing || visaMissing) {
    return true;
  }

  if (rawContext && rawContext.trim().length > 0) {
    const mrz = extractFromMrz(rawContext);
    if (
      mrz.passportNo &&
      normalizePassportNo(passenger.passportNo) !== normalizePassportNo(mrz.passportNo)
    ) {
      return true;
    }
    if (
      mrz.nationality &&
      normalizeNationality(passenger.nationality).toLowerCase() !==
        normalizeNationality(mrz.nationality).toLowerCase()
    ) {
      return true;
    }
    // Flag suspicious Saudi Arabia nationality when document has Saudi visa/hotel boilerplate
    if (
      normalizeNationality(passenger.nationality).toLowerCase() === 'saudi arabia' &&
      UNRELATED_NAT_LINE_RE.test(rawContext)
    ) {
      const detected = detectNationality(rawContext);
      if (detected && detected.toLowerCase() !== 'saudi arabia') {
        return true;
      }
    }
  }

  return false;
}

/**
 * Merges second-pass verified passenger rows into primary rows without
 * overwriting clean, already-verified fields or copying across passengers.
 */
export function mergeVerifiedPassengers(
  primary: ExtractedPassenger[],
  verified: ExtractedPassenger[],
  rawContext?: string
): ExtractedPassenger[] {
  if (verified.length === 0) return primary;
  if (primary.length === 0) return verified;

  return primary.map((p, idx) => {
    const pNormPass = normalizePassportNo(p.passportNo);
    const pNameLower = p.fullName.trim().toLowerCase();

    // Match strictly by passport number first, then by exact/strong name (1:1 fallback only for single-passenger docs)
    const match =
      verified.find(
        (v) =>
          pNormPass !== '-' &&
          normalizePassportNo(v.passportNo) === pNormPass
      ) ??
      verified.find(
        (v) =>
          v.fullName.trim().toLowerCase() === pNameLower ||
          (pNameLower.length >= 4 &&
            (v.fullName.trim().toLowerCase().includes(pNameLower) ||
              pNameLower.includes(v.fullName.trim().toLowerCase())))
      ) ??
      (primary.length === 1 && verified.length === 1 ? verified[0] : undefined);

    if (!match) return p;

    const mrz = rawContext ? extractFromMrz(rawContext) : {};
    const primaryPassValid = p.passportNo && p.passportNo !== '-' && isValidPassportNo(p.passportNo);
    const verifiedPassValid =
      match.passportNo && match.passportNo !== '-' && isValidPassportNo(match.passportNo);
    const mrzPassConflict =
      Boolean(mrz.passportNo) &&
      normalizePassportNo(p.passportNo) !== normalizePassportNo(mrz.passportNo ?? '');

    const finalPassport =
      (!primaryPassValid || mrzPassConflict) && verifiedPassValid
        ? normalizePassportNo(match.passportNo)
        : p.passportNo;

    const primaryNatClean = Boolean(p.nationality && p.nationality !== '-');
    const verifiedNatClean = Boolean(match.nationality && match.nationality !== '-');
    const mrzNatConflict =
      Boolean(mrz.nationality) &&
      normalizeNationality(p.nationality).toLowerCase() !==
        normalizeNationality(mrz.nationality ?? '').toLowerCase();
    const saudiBoilerplateConflict =
      Boolean(rawContext) &&
      normalizeNationality(p.nationality).toLowerCase() === 'saudi arabia' &&
      UNRELATED_NAT_LINE_RE.test(rawContext ?? '');

    const finalNationality =
      (!primaryNatClean || mrzNatConflict || saudiBoilerplateConflict) && verifiedNatClean
        ? normalizeNationality(match.nationality)
        : p.nationality;

    const primaryVisaClean = Boolean(p.visaType && p.visaType !== '-');
    const verifiedVisaClean = Boolean(match.visaType && match.visaType !== '-');
    let finalVisa = !primaryVisaClean && verifiedVisaClean ? match.visaType : p.visaType;
    if ((!finalVisa || finalVisa === '-') && (finalNationality && finalNationality !== '-')) {
      finalVisa = classifyPassportVisaType(finalNationality, rawContext);
    }

    const finalName =
      p.fullName.length < 3 && match.fullName.length >= 3 ? match.fullName : p.fullName;

    return {
      fullName: finalName,
      passportNo: finalPassport,
      nationality: finalNationality,
      visaType: finalVisa,
    };
  });
}

const TOURIST_VISIT_72_COUNTRIES = new Set<string>([
  'albania',
  'andorra',
  'australia',
  'austria',
  'azerbaijan',
  'bahamas',
  'barbados',
  'belgium',
  'bosnia and herzegovina',
  'bosnia',
  'brunei',
  'brunei darussalam',
  'bulgaria',
  'canada',
  'china',
  'hong kong',
  'hong kong sar',
  'macau',
  'macao',
  'macau sar',
  'croatia',
  'cyprus',
  'czech republic',
  'czechia',
  'denmark',
  'estonia',
  'finland',
  'france',
  'georgia',
  'germany',
  'greece',
  'grenada',
  'guyana',
  'hungary',
  'iceland',
  'ireland',
  'italy',
  'japan',
  'kazakhstan',
  'kosovo',
  'kyrgyzstan',
  'kyrgyz republic',
  'latvia',
  'liechtenstein',
  'lithuania',
  'luxembourg',
  'malaysia',
  'maldives',
  'malta',
  'mauritius',
  'mexico',
  'monaco',
  'montenegro',
  'netherlands',
  'new zealand',
  'north macedonia',
  'macedonia',
  'norway',
  'panama',
  'poland',
  'portugal',
  'romania',
  'russia',
  'russian federation',
  'saint kitts and nevis',
  'st kitts and nevis',
  'san marino',
  'serbia',
  'seychelles',
  'singapore',
  'slovakia',
  'slovenia',
  'south africa',
  'south korea',
  'korea',
  'republic of korea',
  'spain',
  'sweden',
  'switzerland',
  'tajikistan',
  'thailand',
  'turkey',
  'turkiye',
  'türkiye',
  'ukraine',
  'united kingdom',
  'uk',
  'great britain',
  'britain',
  'united states',
  'united states of america',
  'usa',
  'us',
  'uzbekistan',
]);

const SAUDI_RESIDENT_RE =
  /\b(iqama|muqeem|saudi\s+resident|ksa\s+resident|resident\s+of\s+saudi|saudi\s+residency|residency\s+permit.*saudi)\b|إقامة|مقيم/i;

const GCC_US_UK_EU_RESIDENT_OR_VISA_RE =
  /\b(gcc\s+resident|resident\s+of\s+(bahrain|kuwait|oman|qatar|uae|united\s+arab\s+emirates)|(bahrain|kuwait|oman|qatar|uae|emirates)\s+(resident|residency|id)|emirates\s+id|green\s+card|us\s+permanent\s+resident|uk\s+permanent\s+resident|\bilr\b|indefinite\s+leave\s+to\s+remain|settled\s+status|eu\s+permanent\s+resident|schengen\s+visa|(us|uk|schengen)\s+(visit|business|tourist)\s+visa)\b/i;

/**
 * Classifies visaType for standalone Passport / Residency documents using the
 * exact 4-tier priority:
 * 1. Saudi resident (Iqama) -> RESIDENT
 * 2. GCC / US / UK / EU permanent resident or valid used US/UK/Schengen visa -> TOURIST VISIT
 * 3. Any of the 72 eligible passport nationalities -> TOURIST VISIT
 * 4. All other passport nationalities -> UMRAH
 */
export function classifyPassportVisaType(
  nationality: string,
  rawContext?: string
): 'RESIDENT' | 'TOURIST VISIT' | 'UMRAH' {
  if (rawContext && SAUDI_RESIDENT_RE.test(rawContext)) {
    return 'RESIDENT';
  }
  if (rawContext && GCC_US_UK_EU_RESIDENT_OR_VISA_RE.test(rawContext)) {
    return 'TOURIST VISIT';
  }
  const normNat = normalizeNationality(nationality).trim().toLowerCase();
  if (normNat && TOURIST_VISIT_72_COUNTRIES.has(normNat)) {
    return 'TOURIST VISIT';
  }
  return 'UMRAH';
}
