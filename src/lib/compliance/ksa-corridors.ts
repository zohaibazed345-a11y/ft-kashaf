export interface KsaLocation {
  code: string;
  nameEn: string;
  nameAr: string;
  region: string;
  isBorderCrossing: boolean;
  neighborCountry?: string;
}

export const UMRAH_HUBS: readonly KsaLocation[] = [
  {
    code: 'KAIA-JED',
    nameEn: 'Jeddah — KAIA Airport',
    nameAr: 'جدة — مطار الملك عبدالعزيز الدولي',
    region: 'Makkah',
    isBorderCrossing: false,
  },
  {
    code: 'MKH-HRM',
    nameEn: 'Makkah — Haram & Hotels',
    nameAr: 'مكة المكرمة — الحرم والفنادق',
    region: 'Makkah',
    isBorderCrossing: false,
  },
  {
    code: 'MED-HRM',
    nameEn: 'Madinah — Prophet Mosque & Hotels',
    nameAr: 'المدينة المنورة — المسجد النبوي والفنادق',
    region: 'Madinah',
    isBorderCrossing: false,
  },
  {
    code: 'MED-APT',
    nameEn: 'Madinah — Prince Mohammad Airport',
    nameAr: 'المدينة — مطار الأمير محمد بن عبدالعزيز',
    region: 'Madinah',
    isBorderCrossing: false,
  },
  {
    code: 'MKH-ZRY',
    nameEn: 'Makkah — Ziyarah Sites',
    nameAr: 'مكة المكرمة — مزارات ومشاعر العمرة',
    region: 'Makkah',
    isBorderCrossing: false,
  },
  {
    code: 'MED-ZRY',
    nameEn: 'Madinah — Ziyarah Sites (Quba / Uhud)',
    nameAr: 'المدينة المنورة — مزارات قباء وأحد',
    region: 'Madinah',
    isBorderCrossing: false,
  },
  {
    code: 'JED-CTY',
    nameEn: 'Jeddah — City & Hotels',
    nameAr: 'جدة — المدينة والفنادق',
    region: 'Makkah',
    isBorderCrossing: false,
  },
  {
    code: 'TIF-MQT',
    nameEn: 'Taif — Miqat Qarn Al-Manazil',
    nameAr: 'الطائف — ميقات قرن المنازل',
    region: 'Makkah',
    isBorderCrossing: false,
  },
] as const;

export const UMRAH_CHECKPOINTS: readonly KsaLocation[] = [
  {
    code: 'CHK-SHM',
    nameEn: 'Al-Shumaysi Checkpoint (Makkah Entry)',
    nameAr: 'نقطة تفتيش الشميسي (مدخل مكة)',
    region: 'Makkah',
    isBorderCrossing: true,
    neighborCountry: 'Makkah',
  },
  {
    code: 'CHK-NWR',
    nameEn: 'Al-Nawarriyah Checkpoint (Makkah–Madinah)',
    nameAr: 'نقطة تفتيش النوارية (طريق مكة المدينة)',
    region: 'Makkah',
    isBorderCrossing: true,
    neighborCountry: 'Al-Hijrah Hwy',
  },
  {
    code: 'MQT-DHU',
    nameEn: 'Miqat Dhul Hulayfah (Abyar Ali)',
    nameAr: 'ميقات ذي الحليفة (أبيار علي)',
    region: 'Madinah',
    isBorderCrossing: true,
    neighborCountry: 'Madinah',
  },
  {
    code: 'MQT-JHF',
    nameEn: 'Miqat Al-Juhfah (Rabigh)',
    nameAr: 'ميقات الجحفة (رابغ)',
    region: 'Makkah',
    isBorderCrossing: true,
    neighborCountry: 'Rabigh',
  },
  {
    code: 'CHK-HJR',
    nameEn: 'Al-Hijrah Highway TGA Checkpoint',
    nameAr: 'نقطة تفتيش الهيئة العامة للنقل (طريق الهجرة)',
    region: 'Madinah',
    isBorderCrossing: true,
    neighborCountry: 'TGA',
  },
  {
    code: 'CHK-KAIA',
    nameEn: 'KAIA Hajj & Umrah Terminal Gate',
    nameAr: 'بوابة صالة الحج والعمرة (مطار جدة)',
    region: 'Makkah',
    isBorderCrossing: true,
    neighborCountry: 'KAIA',
  },
] as const;

export interface StandardCorridor {
  id: string;
  originCity: string;
  destinationCity: string;
  borderCrossing: string | null;
  distanceKm: number;
  tripType?: string;
}

export const UMRAH_STANDARD_CORRIDORS: readonly StandardCorridor[] = [
  {
    id: 'UMR-KAIA-MKH',
    originCity: 'Jeddah Airport (KAIA)',
    destinationCity: 'Makkah Hotels',
    borderCrossing: 'Al-Shumaysi Checkpoint (Makkah Entry)',
    distanceKm: 95,
    tripType: 'AIRPORT_PICKUP',
  },
  {
    id: 'UMR-MKH-KAIA',
    originCity: 'Makkah Hotels',
    destinationCity: 'Jeddah Airport (KAIA)',
    borderCrossing: 'Al-Shumaysi Checkpoint (Makkah Entry)',
    distanceKm: 95,
    tripType: 'AIRPORT_DROPOFF',
  },
  {
    id: 'UMR-MKH-MED',
    originCity: 'Makkah Hotels',
    destinationCity: 'Madinah Hotels',
    borderCrossing: 'Al-Nawarriyah Checkpoint (Makkah–Madinah)',
    distanceKm: 450,
    tripType: 'MAKKAH_MADINAH',
  },
  {
    id: 'UMR-MED-MKH',
    originCity: 'Madinah Hotels',
    destinationCity: 'Makkah Hotels',
    borderCrossing: 'Miqat Dhul Hulayfah (Abyar Ali)',
    distanceKm: 450,
    tripType: 'MAKKAH_MADINAH',
  },
  {
    id: 'UMR-MEDAPT-MED',
    originCity: 'Madinah Airport',
    destinationCity: 'Madinah Hotels',
    borderCrossing: null,
    distanceKm: 25,
    tripType: 'AIRPORT_PICKUP',
  },
  {
    id: 'UMR-MED-MEDAPT',
    originCity: 'Madinah Hotels',
    destinationCity: 'Madinah Airport',
    borderCrossing: null,
    distanceKm: 25,
    tripType: 'AIRPORT_DROPOFF',
  },
  {
    id: 'UMR-KAIA-MED',
    originCity: 'Jeddah Airport (KAIA)',
    destinationCity: 'Madinah Hotels',
    borderCrossing: 'Al-Hijrah Highway TGA Checkpoint',
    distanceKm: 410,
    tripType: 'AIRPORT_PICKUP',
  },
  {
    id: 'UMR-MED-KAIA',
    originCity: 'Madinah Hotels',
    destinationCity: 'Jeddah Airport (KAIA)',
    borderCrossing: 'Al-Hijrah Highway TGA Checkpoint',
    distanceKm: 410,
    tripType: 'AIRPORT_DROPOFF',
  },
  {
    id: 'UMR-JEDCTY-MKH',
    originCity: 'Jeddah City',
    destinationCity: 'Makkah Hotels',
    borderCrossing: 'Al-Shumaysi Checkpoint (Makkah Entry)',
    distanceKm: 85,
    tripType: 'HARAM_SHUTTLE',
  },
  {
    id: 'UMR-MKH-JEDCTY',
    originCity: 'Makkah Hotels',
    destinationCity: 'Jeddah City',
    borderCrossing: 'Al-Shumaysi Checkpoint (Makkah Entry)',
    distanceKm: 85,
    tripType: 'HARAM_SHUTTLE',
  },
  {
    id: 'UMR-JEDCTY-MED',
    originCity: 'Jeddah City',
    destinationCity: 'Madinah Hotels',
    borderCrossing: 'Al-Hijrah Highway TGA Checkpoint',
    distanceKm: 420,
    tripType: 'MAKKAH_MADINAH',
  },
  {
    id: 'UMR-MED-JEDCTY',
    originCity: 'Madinah Hotels',
    destinationCity: 'Jeddah City',
    borderCrossing: 'Al-Hijrah Highway TGA Checkpoint',
    distanceKm: 420,
    tripType: 'MAKKAH_MADINAH',
  },
] as const;

// Backward-compatible aliases
export const KSA_CITIES = UMRAH_HUBS;
export const KSA_BORDER_CROSSINGS = UMRAH_CHECKPOINTS;
export const KSA_STANDARD_CORRIDORS = UMRAH_STANDARD_CORRIDORS;

/**
 * Generates a TGA/Nusuk-compliant Umrah Kashaf manifest number: KSH-YYYYMMDD-XXXXX
 */
export function generateKashafManifestNumber(
  date: Date = new Date(),
  sequence?: number
): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const seqNum =
    typeof sequence === 'number'
      ? Math.max(1, Math.floor(sequence))
      : Math.floor(10000 + Math.random() * 90000);
  const seqStr = String(seqNum).padStart(5, '0').slice(-5);

  return `KSH-${year}${month}${day}-${seqStr}`;
}
