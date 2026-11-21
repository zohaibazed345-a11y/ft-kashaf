import type { IdentityType } from '@/db/schema';

const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function toWesternDigits(input: string): string {
  return input.replace(/[٠-٩]/g, (char) => {
    const idx = ARABIC_INDIC_DIGITS.indexOf(char);
    return idx >= 0 ? String(idx) : char;
  });
}

/**
 * Official Saudi MOI / Civil Status checksum (Luhn algorithm variant)
 * for 10-digit National IDs (1xxxxxxxxx) and Iqamas (2xxxxxxxxx).
 */
export function verifySaudiCivilChecksum(id: string): boolean {
  const normalized = toWesternDigits(id).trim();
  if (!/^\d{10}$/.test(normalized)) {
    return false;
  }

  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    const digit = Number(normalized[i]);
    if (i % 2 === 0) {
      const doubled = digit * 2;
      sum += doubled >= 10 ? Math.floor(doubled / 10) + (doubled % 10) : doubled;
    } else {
      sum += digit;
    }
  }

  return sum % 10 === 0;
}

export interface IdentityValidationResult {
  valid: boolean;
  normalized: string;
  errorKey?: string;
}

export function validateSaudiIdentity(
  type: IdentityType,
  value: string,
  nationality?: string
): IdentityValidationResult {
  const cleaned = toWesternDigits(value).replace(/[\s-]+/g, '').toUpperCase();

  if (!cleaned) {
    return { valid: false, normalized: '', errorKey: 'validation.required' };
  }

  switch (type) {
    case 'NATIONAL_ID': {
      if (!/^1\d{9}$/.test(cleaned) || !verifySaudiCivilChecksum(cleaned)) {
        return {
          valid: false,
          normalized: cleaned,
          errorKey: 'validation.invalidNationalId',
        };
      }
      return { valid: true, normalized: cleaned };
    }

    case 'IQAMA': {
      if (!/^2\d{9}$/.test(cleaned) || !verifySaudiCivilChecksum(cleaned)) {
        return {
          valid: false,
          normalized: cleaned,
          errorKey: 'validation.invalidIqama',
        };
      }
      return { valid: true, normalized: cleaned };
    }

    case 'BORDER_NUMBER': {
      if (!/^[34]\d{9}$/.test(cleaned)) {
        return {
          valid: false,
          normalized: cleaned,
          errorKey: 'validation.invalidBorderNumber',
        };
      }
      return { valid: true, normalized: cleaned };
    }

    case 'PASSPORT': {
      if (!/^[A-Z0-9]{6,12}$/.test(cleaned)) {
        return {
          valid: false,
          normalized: cleaned,
          errorKey: 'validation.invalidPassport',
        };
      }
      if (!nationality || nationality.trim().length < 2) {
        return {
          valid: false,
          normalized: cleaned,
          errorKey: 'validation.nationalityRequired',
        };
      }
      return { valid: true, normalized: cleaned };
    }

    default:
      return {
        valid: false,
        normalized: cleaned,
        errorKey: 'validation.required',
      };
  }
}

export function detectIdentityTypeFromNumber(value: string): IdentityType | null {
  const cleaned = toWesternDigits(value).replace(/[\s-]+/g, '').toUpperCase();
  if (!cleaned) return null;

  if (/^1\d{9}$/.test(cleaned)) return 'NATIONAL_ID';
  if (/^2\d{9}$/.test(cleaned)) return 'IQAMA';
  if (/^[34]\d{9}$/.test(cleaned)) return 'BORDER_NUMBER';
  if (/^[A-Z0-9]{6,12}$/.test(cleaned) && /[A-Z]/.test(cleaned)) {
    return 'PASSPORT';
  }
  return null;
}
