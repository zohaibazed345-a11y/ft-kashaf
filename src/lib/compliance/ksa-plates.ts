const WESTERN_TO_ARABIC: Record<string, string> = {
  '0': '٠',
  '1': '١',
  '2': '٢',
  '3': '٣',
  '4': '٤',
  '5': '٥',
  '6': '٦',
  '7': '٧',
  '8': '٨',
  '9': '٩',
};

const ARABIC_TO_WESTERN: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

/**
 * Official Saudi Traffic Department (Moroor) dual-language plate letter pairs.
 */
export const SAUDI_PLATE_LETTER_MAP: Record<string, string> = {
  A: 'أ',
  B: 'ب',
  J: 'ح',
  D: 'د',
  R: 'ر',
  S: 'س',
  X: 'ص',
  T: 'ط',
  E: 'ع',
  G: 'ق',
  K: 'ك',
  L: 'ل',
  Z: 'م',
  N: 'ن',
  H: 'هـ',
  U: 'و',
  V: 'ى',
};

export function normalizeArabicNumerals(input: string): string {
  return input.replace(/[٠-٩]/g, (ch) => ARABIC_TO_WESTERN[ch] ?? ch);
}

export function toArabicNumerals(input: string): string {
  return input.replace(/[0-9]/g, (ch) => WESTERN_TO_ARABIC[ch] ?? ch);
}

export function formatDualSaudiPlate(
  digits: string,
  lettersEn: string
): { plateEn: string; plateAr: string } {
  const cleanDigits = normalizeArabicNumerals(digits).replace(/\D/g, '').slice(0, 4);
  const cleanLettersEn = lettersEn
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 3);

  const arabicLetters = cleanLettersEn
    .split('')
    .map((letter) => SAUDI_PLATE_LETTER_MAP[letter] ?? letter)
    .join(' ');

  const arabicDigits = toArabicNumerals(cleanDigits);

  return {
    plateEn: `${cleanLettersEn} ${cleanDigits}`.trim(),
    plateAr: `${arabicLetters} ${arabicDigits}`.trim(),
  };
}

export interface PlateValidationResult {
  valid: boolean;
  errorKey?: string;
}

export function validateSaudiPlate(
  plateEn: string,
  plateAr: string
): PlateValidationResult {
  const normalizedEn = normalizeArabicNumerals(plateEn).trim().toUpperCase();
  const normalizedAr = plateAr.trim();

  if (!normalizedEn || !normalizedAr) {
    return { valid: false, errorKey: 'validation.invalidPlate' };
  }

  // Match either "ABC 1234" or "1234 ABC"
  const lettersMatch = normalizedEn.match(/[A-Z]{3}/);
  const digitsMatch = normalizedEn.match(/\d{1,4}/);

  if (!lettersMatch || !digitsMatch) {
    return { valid: false, errorKey: 'validation.invalidPlate' };
  }

  const letters = lettersMatch[0];
  const allLettersAllowed = letters
    .split('')
    .every((ch) => Object.prototype.hasOwnProperty.call(SAUDI_PLATE_LETTER_MAP, ch));

  if (!allLettersAllowed) {
    return { valid: false, errorKey: 'validation.invalidPlate' };
  }

  return { valid: true };
}

/**
 * Saudi Vehicle Sequence Number (typically 8 to 10 numeric digits on Istimara).
 */
export function validateSaudiSequenceNumber(seq: string): boolean {
  const normalized = normalizeArabicNumerals(seq).replace(/\s+/g, '');
  return /^\d{7,12}$/.test(normalized);
}

/**
 * ISO 3779 17-character Vehicle Identification Number (VIN), excluding I, O, Q.
 */
export function validateChassisVin(vin: string): boolean {
  const normalized = vin.trim().toUpperCase();
  return /^[A-HJ-NPR-Z0-9]{17}$/.test(normalized);
}

/**
 * 10-digit Saudi Commercial Registration (Sajil / CR) starting with 1-5.
 */
export function validateSaudiCrNumber(cr: string): boolean {
  const normalized = normalizeArabicNumerals(cr).replace(/\s+/g, '');
  return /^[1-5]\d{9}$/.test(normalized);
}
