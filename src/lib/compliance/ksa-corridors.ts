export interface KsaLocation {
  code: string;
  nameEn: string;
  nameAr: string;
  region: string;
  isBorderCrossing: boolean;
  neighborCountry?: string;
}

export const KSA_CITIES: readonly KsaLocation[] = [
  { code: 'RUH', nameEn: 'Riyadh', nameAr: 'الرياض', region: 'Riyadh', isBorderCrossing: false },
  { code: 'JED', nameEn: 'Jeddah', nameAr: 'جدة', region: 'Makkah', isBorderCrossing: false },
  { code: 'MKH', nameEn: 'Makkah', nameAr: 'مكة المكرمة', region: 'Makkah', isBorderCrossing: false },
  { code: 'MED', nameEn: 'Madinah', nameAr: 'المدينة المنورة', region: 'Madinah', isBorderCrossing: false },
  { code: 'DMM', nameEn: 'Dammam', nameAr: 'الدمام', region: 'Eastern Province', isBorderCrossing: false },
  { code: 'KHB', nameEn: 'Khobar', nameAr: 'الخبر', region: 'Eastern Province', isBorderCrossing: false },
  { code: 'JUB', nameEn: 'Jubail', nameAr: 'الجبيل', region: 'Eastern Province', isBorderCrossing: false },
  { code: 'YNB', nameEn: 'Yanbu', nameAr: 'ينبع', region: 'Madinah', isBorderCrossing: false },
  { code: 'TUU', nameEn: 'Tabuk', nameAr: 'تبوك', region: 'Tabuk', isBorderCrossing: false },
  { code: 'ELQ', nameEn: 'Buraidah', nameAr: 'بريدة', region: 'Al-Qassim', isBorderCrossing: false },
  { code: 'AHB', nameEn: 'Abha', nameAr: 'أبها', region: 'Asir', isBorderCrossing: false },
  { code: 'KMX', nameEn: 'Khamis Mushait', nameAr: 'خميس مشيط', region: 'Asir', isBorderCrossing: false },
  { code: 'GIZ', nameEn: 'Jazan', nameAr: 'جازان', region: 'Jazan', isBorderCrossing: false },
  { code: 'EAM', nameEn: 'Najran', nameAr: 'نجران', region: 'Najran', isBorderCrossing: false },
  { code: 'HAS', nameEn: 'Hail', nameAr: 'حائل', region: 'Hail', isBorderCrossing: false },
  { code: 'AJF', nameEn: 'Sakaka', nameAr: 'سكاكا', region: 'Al-Jouf', isBorderCrossing: false },
] as const;

export const KSA_BORDER_CROSSINGS: readonly KsaLocation[] = [
  {
    code: 'BRD-BTH',
    nameEn: 'Al Batha',
    nameAr: 'منفذ البطحاء',
    region: 'Eastern Province',
    isBorderCrossing: true,
    neighborCountry: 'UAE',
  },
  {
    code: 'BRD-KFC',
    nameEn: 'King Fahd Causeway',
    nameAr: 'جسر الملك فهد',
    region: 'Eastern Province',
    isBorderCrossing: true,
    neighborCountry: 'Bahrain',
  },
  {
    code: 'BRD-SLW',
    nameEn: 'Salwa',
    nameAr: 'منفذ سلوى',
    region: 'Eastern Province',
    isBorderCrossing: true,
    neighborCountry: 'Qatar',
  },
  {
    code: 'BRD-HDT',
    nameEn: 'Al Haditha',
    nameAr: 'منفذ الحديثة',
    region: 'Al-Jouf',
    isBorderCrossing: true,
    neighborCountry: 'Jordan',
  },
  {
    code: 'BRD-HLM',
    nameEn: 'Halat Ammar',
    nameAr: 'منفذ حالة عمار',
    region: 'Tabuk',
    isBorderCrossing: true,
    neighborCountry: 'Jordan',
  },
  {
    code: 'BRD-KHF',
    nameEn: 'Al Khafji / Al Nuwaiseeb',
    nameAr: 'منفذ الخفجي',
    region: 'Eastern Province',
    isBorderCrossing: true,
    neighborCountry: 'Kuwait',
  },
  {
    code: 'BRD-WDA',
    nameEn: 'Al Wadeeah',
    nameAr: 'منفذ الوديعة',
    region: 'Najran',
    isBorderCrossing: true,
    neighborCountry: 'Yemen',
  },
  {
    code: 'BRD-ARR',
    nameEn: 'Jadidat Arar',
    nameAr: 'منفذ جديدة عرعر',
    region: 'Northern Borders',
    isBorderCrossing: true,
    neighborCountry: 'Iraq',
  },
] as const;

export interface StandardCorridor {
  id: string;
  originCity: string;
  destinationCity: string;
  borderCrossing: string | null;
  distanceKm: number;
}

export const KSA_STANDARD_CORRIDORS: readonly StandardCorridor[] = [
  {
    id: 'COR-RUH-DMM',
    originCity: 'Riyadh',
    destinationCity: 'Dammam',
    borderCrossing: null,
    distanceKm: 410,
  },
  {
    id: 'COR-RUH-JED',
    originCity: 'Riyadh',
    destinationCity: 'Jeddah',
    borderCrossing: null,
    distanceKm: 950,
  },
  {
    id: 'COR-DMM-BTH',
    originCity: 'Dammam',
    destinationCity: 'Al Batha',
    borderCrossing: 'Al Batha',
    distanceKm: 430,
  },
  {
    id: 'COR-JED-HDT',
    originCity: 'Jeddah',
    destinationCity: 'Al Haditha',
    borderCrossing: 'Al Haditha',
    distanceKm: 1380,
  },
  {
    id: 'COR-RUH-SLW',
    originCity: 'Riyadh',
    destinationCity: 'Salwa',
    borderCrossing: 'Salwa',
    distanceKm: 465,
  },
] as const;

/**
 * Generates a TGA-compliant Kashaf manifest number: KSH-YYYYMMDD-XXXXX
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
