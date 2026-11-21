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

const KNOWN_NATIONALITIES = [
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
];

const VISA_TYPES = ['UMRAH', 'HAJJ', 'VISIT', 'TOURIST', 'RESIDENT', 'IQAMA'];

/**
 * Extracts readable text from a PDF buffer using Node's built-in zlib
 * (handles both uncompressed and FlateDecode content streams).
 */
export function extractTextFromPdfBuffer(buffer: Buffer): string {
  const raw = buffer.toString('latin1');
  const chunks: string[] = [];

  const extractPdfStringOps = (content: string) => {
    // Match (text) Tj or [(text) ...] TJ
    const parenRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
    let match: RegExpExecArray | null;
    while ((match = parenRegex.exec(content)) !== null) {
      const cleaned = match[1]
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '\r')
        .replace(/\\t/g, '\t')
        .replace(/\\\(/g, '(')
        .replace(/\\\)/g, ')')
        .replace(/\\\\/g, '\\')
        .trim();
      if (cleaned.length > 0) {
        chunks.push(cleaned);
      }
    }
  };

  // Decompress FlateDecode streams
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

function detectNationality(text: string): string {
  const lower = text.toLowerCase();
  for (const nat of KNOWN_NATIONALITIES) {
    if (lower.includes(nat.toLowerCase())) {
      return nat;
    }
  }
  return 'Pakistan';
}

function detectVisaType(text: string): string {
  const upper = text.toUpperCase();
  for (const v of VISA_TYPES) {
    if (upper.includes(v)) return v;
  }
  return 'UMRAH';
}

function detectHub(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (lower.includes('jeddah') || lower.includes('kaia') || lower.includes('جدة')) {
    return 'Jeddah — KAIA Airport';
  }
  if (lower.includes('makkah') || lower.includes('mecca') || lower.includes('مكة')) {
    return 'Makkah — Haram & Hotels';
  }
  if (lower.includes('madinah') || lower.includes('medina') || lower.includes('المدينة')) {
    return 'Madinah — Prophet Mosque & Hotels';
  }
  if (lower.includes('taif') || lower.includes('الطائف')) {
    return 'Taif — Miqat Qarn Al-Manazil';
  }
  return undefined;
}

/**
 * Deterministic parser for passenger lists & trip metadata from text/PDF/OCR output.
 */
export function parsePassengersAndTripFromText(text: string): {
  passengers: ExtractedPassenger[];
  extractedTrip: ExtractedTripMetadata;
} {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 3);

  const extractedTrip: ExtractedTripMetadata = {};
  const passengers: ExtractedPassenger[] = [];
  const seenPassports = new Set<string>();

  // Extract trip metadata
  const dateMatch = text.match(/\b(20\d{2}-\d{2}-\d{2}|\d{2}\/\d{2}\/20\d{2})\b/);
  if (dateMatch) {
    extractedTrip.tripDate = dateMatch[1];
  }
  const timeMatch = text.match(/\b([01]?\d|2[0-3]):[0-5]\d\b/);
  if (timeMatch) {
    extractedTrip.tripTime = timeMatch[0];
  }

  for (const line of lines) {
    const lower = line.toLowerCase();
    if (!extractedTrip.customerName && /(customer|group|agency|company|المجموعة|العميل)\s*[:\-]/i.test(line)) {
      const val = line.split(/[:\-]/).slice(1).join(' ').trim();
      if (val.length >= 2) extractedTrip.customerName = val.slice(0, 120);
      continue;
    }
    if (!extractedTrip.originCity && /(origin|from|pickup|من|الانطلاق)\s*[:\-]/i.test(line)) {
      extractedTrip.originCity = detectHub(line) ?? line.split(/[:\-]/).slice(1).join(' ').trim();
      continue;
    }
    if (!extractedTrip.destinationCity && /(destination|to|dropoff|إلى|الوصول)\s*[:\-]/i.test(line)) {
      extractedTrip.destinationCity = detectHub(line) ?? line.split(/[:\-]/).slice(1).join(' ').trim();
      continue;
    }

    // Skip obvious header lines
    if (
      lower.includes('full name') &&
      (lower.includes('passport') || lower.includes('nationality'))
    ) {
      continue;
    }

    // 1. Delimited row (comma, tab, pipe)
    if (/[,\t|]/.test(line)) {
      const parts = line
        .split(/[,\t|]+/)
        .map((p) => p.replace(/^\d+[.)]\s*/, '').trim())
        .filter(Boolean);
      if (parts.length >= 2) {
        const passportCandidate =
          parts.find((p) => /^[A-Z]{1,3}\d{5,9}$/i.test(p) || /^\d{8,10}$/.test(p)) ??
          parts[1];
        const nameCandidate =
          parts.find((p) => p !== passportCandidate && /[A-Za-z\u0600-\u06FF]{2,}/.test(p)) ??
          parts[0];
        if (nameCandidate && passportCandidate && !seenPassports.has(passportCandidate.toUpperCase())) {
          seenPassports.add(passportCandidate.toUpperCase());
          passengers.push({
            fullName: nameCandidate.slice(0, 180),
            passportNo: passportCandidate.toUpperCase().slice(0, 40),
            nationality: parts[2] || detectNationality(line),
            visaType: parts[3] ? parts[3].toUpperCase() : detectVisaType(line),
          });
        }
        continue;
      }
    }

    // 2. Freeform line containing a passport number
    const passportMatch = line.match(/\b([A-Z]{1,2}\d{6,9})\b/i);
    if (passportMatch) {
      const passportNo = passportMatch[1].toUpperCase();
      if (seenPassports.has(passportNo)) continue;
      seenPassports.add(passportNo);

      const withoutPassport = line
        .replace(passportMatch[0], '')
        .replace(/^\d+[.)\-\s]+/, '')
        .trim();
      const nationality = detectNationality(withoutPassport);
      const visaType = detectVisaType(withoutPassport);
      const fullName = withoutPassport
        .replace(new RegExp(nationality, 'ig'), '')
        .replace(new RegExp(visaType, 'ig'), '')
        .replace(/[\-|,:]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (fullName.length >= 2) {
        passengers.push({
          fullName: fullName.slice(0, 180),
          passportNo,
          nationality,
          visaType,
        });
      }
    }

    if (passengers.length >= 45) break;
  }

  return {
    passengers: passengers.slice(0, 45),
    extractedTrip,
  };
}
