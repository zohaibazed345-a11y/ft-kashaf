export interface KsaLocation {
  code: string;
  nameEn: string;
  nameAr: string;
  region: string;
  isBorderCrossing: boolean;
  neighborCountry?: string;
}

export const UMRAH_HUBS: readonly KsaLocation[] = [
  // Makkah Region
  {
    code: 'KAIA-JED',
    nameEn: 'Jeddah Airport (KAIA)',
    nameAr: 'مطار الملك عبدالعزيز الدولي (جدة)',
    region: 'Makkah',
    isBorderCrossing: false,
  },
  {
    code: 'JED-CTY',
    nameEn: 'Jeddah City',
    nameAr: 'جدة — المدينة والفنادق',
    region: 'Makkah',
    isBorderCrossing: false,
  },
  {
    code: 'JED-PRT',
    nameEn: 'Jeddah Islamic Port',
    nameAr: 'ميناء جدة الإسلامي',
    region: 'Makkah',
    isBorderCrossing: false,
  },
  {
    code: 'MKH-HRM',
    nameEn: 'Makkah Hotels',
    nameAr: 'مكة المكرمة — الحرم والفنادق',
    region: 'Makkah',
    isBorderCrossing: false,
  },
  {
    code: 'MKH-ZRY',
    nameEn: 'Makkah Ziyarah Sites (Arafat / Mina / Muzdalifah)',
    nameAr: 'مكة المكرمة — المشاعر والمزارات (عرفات / منى / مزدلفة)',
    region: 'Makkah',
    isBorderCrossing: false,
  },
  {
    code: 'TIF-CTY',
    nameEn: 'Taif City',
    nameAr: 'الطائف — المدينة',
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
  {
    code: 'TIF-HDA',
    nameEn: 'Taif — Al-Hada',
    nameAr: 'الطائف — الهدا',
    region: 'Makkah',
    isBorderCrossing: false,
  },
  {
    code: 'RBG-CTY',
    nameEn: 'Rabigh',
    nameAr: 'رابغ',
    region: 'Makkah',
    isBorderCrossing: false,
  },
  {
    code: 'LTH-CTY',
    nameEn: 'Al-Lith',
    nameAr: 'الليث',
    region: 'Makkah',
    isBorderCrossing: false,
  },
  {
    code: 'QNF-CTY',
    nameEn: 'Al-Qunfudhah',
    nameAr: 'القنفذة',
    region: 'Makkah',
    isBorderCrossing: false,
  },

  // Madinah Region
  {
    code: 'MED-HRM',
    nameEn: 'Madinah Hotels',
    nameAr: 'المدينة المنورة — المسجد النبوي والفنادق',
    region: 'Madinah',
    isBorderCrossing: false,
  },
  {
    code: 'MED-APT',
    nameEn: 'Madinah Airport',
    nameAr: 'مطار الأمير محمد بن عبدالعزيز (المدينة)',
    region: 'Madinah',
    isBorderCrossing: false,
  },
  {
    code: 'MED-ZRY',
    nameEn: 'Madinah Ziyarah Sites (Quba / Uhud)',
    nameAr: 'المدينة المنورة — مزارات قباء وأحد',
    region: 'Madinah',
    isBorderCrossing: false,
  },
  {
    code: 'BDR-CTY',
    nameEn: 'Badr',
    nameAr: 'بدر',
    region: 'Madinah',
    isBorderCrossing: false,
  },
  {
    code: 'YNB-CTY',
    nameEn: 'Yanbu',
    nameAr: 'ينبع',
    region: 'Madinah',
    isBorderCrossing: false,
  },
  {
    code: 'KHB-CTY',
    nameEn: 'Khaybar',
    nameAr: 'خيبر',
    region: 'Madinah',
    isBorderCrossing: false,
  },
  {
    code: 'ULA-CTY',
    nameEn: 'Al-Ula',
    nameAr: 'العلا',
    region: 'Madinah',
    isBorderCrossing: false,
  },

  // Central Region
  {
    code: 'RUH-CTY',
    nameEn: 'Riyadh City & Hotels',
    nameAr: 'الرياض — المدينة والفنادق',
    region: 'Central',
    isBorderCrossing: false,
  },
  {
    code: 'RUH-APT',
    nameEn: 'Riyadh Airport (RUH)',
    nameAr: 'مطار الملك خالد الدولي (الرياض)',
    region: 'Central',
    isBorderCrossing: false,
  },
  {
    code: 'KRJ-CTY',
    nameEn: 'Al-Kharj',
    nameAr: 'الخرج',
    region: 'Central',
    isBorderCrossing: false,
  },
  {
    code: 'MJM-CTY',
    nameEn: "Al-Majma'ah",
    nameAr: 'المجمعة',
    region: 'Central',
    isBorderCrossing: false,
  },
  {
    code: 'QSM-CTY',
    nameEn: 'Qassim (Buraidah / Unaizah)',
    nameAr: 'القصيم (بريدة / عنيزة)',
    region: 'Central',
    isBorderCrossing: false,
  },
  {
    code: 'WDW-CTY',
    nameEn: 'Wadi Al-Dawasir',
    nameAr: 'وادي الدواسر',
    region: 'Central',
    isBorderCrossing: false,
  },

  // Eastern Region
  {
    code: 'DMM-CTY',
    nameEn: 'Dammam',
    nameAr: 'الدمام',
    region: 'Eastern',
    isBorderCrossing: false,
  },
  {
    code: 'KHB-EST',
    nameEn: 'Al-Khobar',
    nameAr: 'الخبر',
    region: 'Eastern',
    isBorderCrossing: false,
  },
  {
    code: 'DHR-CTY',
    nameEn: 'Dhahran',
    nameAr: 'الظهران',
    region: 'Eastern',
    isBorderCrossing: false,
  },
  {
    code: 'JBL-CTY',
    nameEn: 'Jubail',
    nameAr: 'الجبيل',
    region: 'Eastern',
    isBorderCrossing: false,
  },
  {
    code: 'AHS-CTY',
    nameEn: 'Al-Ahsa (Hofuf)',
    nameAr: 'الأحساء (الهفوف)',
    region: 'Eastern',
    isBorderCrossing: false,
  },
  {
    code: 'HFR-CTY',
    nameEn: 'Hafr Al-Batin',
    nameAr: 'حفر الباطن',
    region: 'Eastern',
    isBorderCrossing: false,
  },

  // Northern Region
  {
    code: 'TBK-CTY',
    nameEn: 'Tabuk',
    nameAr: 'تبوك',
    region: 'Northern',
    isBorderCrossing: false,
  },
  {
    code: 'HIL-CTY',
    nameEn: 'Hail',
    nameAr: 'حائل',
    region: 'Northern',
    isBorderCrossing: false,
  },
  {
    code: 'SKK-CTY',
    nameEn: 'Sakaka / Al-Jawf',
    nameAr: 'سكاكا / الجوف',
    region: 'Northern',
    isBorderCrossing: false,
  },
  {
    code: 'ARR-CTY',
    nameEn: 'Arar',
    nameAr: 'عرعر',
    region: 'Northern',
    isBorderCrossing: false,
  },

  // Southern Region
  {
    code: 'ABH-CTY',
    nameEn: 'Abha',
    nameAr: 'أبها',
    region: 'Southern',
    isBorderCrossing: false,
  },
  {
    code: 'KMS-CTY',
    nameEn: 'Khamis Mushait',
    nameAr: 'خميس مشيط',
    region: 'Southern',
    isBorderCrossing: false,
  },
  {
    code: 'BHA-CTY',
    nameEn: 'Al-Baha',
    nameAr: 'الباحة',
    region: 'Southern',
    isBorderCrossing: false,
  },
  {
    code: 'JZN-CTY',
    nameEn: 'Jazan',
    nameAr: 'جازان',
    region: 'Southern',
    isBorderCrossing: false,
  },
  {
    code: 'NJR-CTY',
    nameEn: 'Najran',
    nameAr: 'نجران',
    region: 'Southern',
    isBorderCrossing: false,
  },
] as const;

export const UMRAH_CHECKPOINTS: readonly KsaLocation[] = [
  // Makkah / Jeddah / Madinah
  {
    code: 'CHK-SHM',
    nameEn: 'Al-Shumaysi Checkpoint (Makkah Entry)',
    nameAr: 'نقطة تفتيش الشميسي (مدخل مكة)',
    region: 'Makkah',
    isBorderCrossing: true,
    neighborCountry: 'MOI / Makkah Entry',
  },
  {
    code: 'CHK-BHR',
    nameEn: 'Al-Bahrah Checkpoint',
    nameAr: 'نقطة تفتيش بحرة',
    region: 'Makkah',
    isBorderCrossing: true,
    neighborCountry: 'MOI / Jeddah–Makkah',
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
    code: 'CHK-HJR',
    nameEn: 'Al-Hijrah Highway TGA Checkpoint',
    nameAr: 'نقطة تفتيش طريق الهجرة (الهيئة العامة للنقل)',
    region: 'Madinah',
    isBorderCrossing: true,
    neighborCountry: 'TGA / Al-Hijrah Hwy',
  },
  {
    code: 'CHK-YTM',
    nameEn: 'Al-Yutamah Checkpoint',
    nameAr: 'نقطة تفتيش اليتمة',
    region: 'Madinah',
    isBorderCrossing: true,
    neighborCountry: 'MOI / Al-Hijrah Hwy',
  },
  {
    code: 'MQT-DHU',
    nameEn: 'Miqat Dhul Hulayfah (Abyar Ali)',
    nameAr: 'ميقات ذي الحليفة — أبيار علي',
    region: 'Madinah',
    isBorderCrossing: true,
    neighborCountry: 'Miqat / Madinah',
  },
  {
    code: 'CHK-DHB',
    nameEn: 'Dhahban Checkpoint',
    nameAr: 'نقطة تفتيش ذهبان',
    region: 'Makkah',
    isBorderCrossing: true,
    neighborCountry: 'MOI / North Jeddah',
  },
  {
    code: 'MQT-JHF',
    nameEn: 'Miqat Al-Juhfah (Rabigh)',
    nameAr: 'ميقات الجحفة — رابغ',
    region: 'Makkah',
    isBorderCrossing: true,
    neighborCountry: 'Miqat / Rabigh',
  },
  {
    code: 'CHK-BDR',
    nameEn: 'Badr Checkpoint',
    nameAr: 'نقطة تفتيش بدر',
    region: 'Madinah',
    isBorderCrossing: true,
    neighborCountry: 'MOI / Yanbu–Madinah',
  },
  {
    code: 'CHK-FRS',
    nameEn: 'Al-Furaish Checkpoint',
    nameAr: 'نقطة تفتيش الفريش',
    region: 'Madinah',
    isBorderCrossing: true,
    neighborCountry: 'MOI / Yanbu–Madinah',
  },
  {
    code: 'CHK-KAIA',
    nameEn: 'KAIA Hajj & Umrah Terminal Gate',
    nameAr: 'بوابة صالة الحج والعمرة (مطار جدة)',
    region: 'Makkah',
    isBorderCrossing: true,
    neighborCountry: 'KAIA Airport',
  },

  // Taif / Riyadh / Central
  {
    code: 'CHK-KAR',
    nameEn: 'Al-Kar / Al-Hada Checkpoint',
    nameAr: 'نقطة تفتيش الكر — الهدا',
    region: 'Makkah',
    isBorderCrossing: true,
    neighborCountry: 'MOI / Makkah–Taif',
  },
  {
    code: 'MQT-QRN',
    nameEn: 'Al-Sail Al-Kabir / Miqat Qarn Al-Manazil',
    nameAr: 'نقطة تفتيش السيل الكبير — ميقات قرن المنازل',
    region: 'Makkah',
    isBorderCrossing: true,
    neighborCountry: 'Miqat / Taif–Makkah',
  },
  {
    code: 'CHK-QDY',
    nameEn: 'Halban / Al-Qudiyah Riyadh Entry Checkpoint',
    nameAr: 'نقطة تفتيش القدية — مدخل الرياض',
    region: 'Central',
    isBorderCrossing: true,
    neighborCountry: 'MOI / Riyadh West',
  },
  {
    code: 'CHK-SLB',
    nameEn: 'Salbukh Checkpoint',
    nameAr: 'نقطة تفتيش صلبوخ',
    region: 'Central',
    isBorderCrossing: true,
    neighborCountry: 'MOI / Riyadh–Qassim',
  },
  {
    code: 'CHK-GHT',
    nameEn: 'Al-Ghat Checkpoint',
    nameAr: 'نقطة تفتيش الغاط',
    region: 'Central',
    isBorderCrossing: true,
    neighborCountry: 'MOI / Riyadh–Qassim',
  },

  // Eastern & GCC Borders
  {
    code: 'CHK-SAD',
    nameEn: 'Saad Checkpoint',
    nameAr: 'نقطة تفتيش سعد',
    region: 'Eastern',
    isBorderCrossing: true,
    neighborCountry: 'MOI / Riyadh–Dammam',
  },
  {
    code: 'CHK-ABH',
    nameEn: 'Abu Hadriyah Checkpoint',
    nameAr: 'نقطة تفتيش أبو حدرية',
    region: 'Eastern',
    isBorderCrossing: true,
    neighborCountry: 'MOI / Eastern Hwy',
  },
  {
    code: 'BRD-KFC',
    nameEn: 'King Fahd Causeway — Bahrain',
    nameAr: 'جسر الملك فهد — البحرين',
    region: 'Eastern',
    isBorderCrossing: true,
    neighborCountry: 'Bahrain',
  },
  {
    code: 'BRD-SLW',
    nameEn: 'Salwa Border — Qatar',
    nameAr: 'منفذ سلوى — قطر',
    region: 'Eastern',
    isBorderCrossing: true,
    neighborCountry: 'Qatar',
  },
  {
    code: 'BRD-BTH',
    nameEn: 'Al-Batha Border — UAE',
    nameAr: 'منفذ البطحاء — الإمارات',
    region: 'Eastern',
    isBorderCrossing: true,
    neighborCountry: 'UAE',
  },
  {
    code: 'BRD-KHF',
    nameEn: 'Al-Khafji Border — Kuwait',
    nameAr: 'منفذ الخفجي — الكويت',
    region: 'Eastern',
    isBorderCrossing: true,
    neighborCountry: 'Kuwait',
  },
  {
    code: 'BRD-RQI',
    nameEn: 'Al-Nuwaiseeb / Al-Ruqi Border',
    nameAr: 'منفذ الرقعي — الكويت',
    region: 'Eastern',
    isBorderCrossing: true,
    neighborCountry: 'Kuwait',
  },

  // North & South + International Borders
  {
    code: 'CHK-KHB',
    nameEn: 'Khaybar Checkpoint',
    nameAr: 'نقطة تفتيش خيبر',
    region: 'Madinah',
    isBorderCrossing: true,
    neighborCountry: 'MOI / Madinah–Tabuk',
  },
  {
    code: 'BRD-HLM',
    nameEn: 'Halat Ammar Border — Jordan',
    nameAr: 'منفذ حالة عمار — الأردن',
    region: 'Northern',
    isBorderCrossing: true,
    neighborCountry: 'Jordan',
  },
  {
    code: 'BRD-HDT',
    nameEn: 'Al-Hadithah Border — Jordan',
    nameAr: 'منفذ الحديثة — الأردن',
    region: 'Northern',
    isBorderCrossing: true,
    neighborCountry: 'Jordan',
  },
  {
    code: 'CHK-DRB',
    nameEn: 'Al-Darb Checkpoint — Jazan',
    nameAr: 'نقطة تفتيش الدرب — جازان',
    region: 'Southern',
    isBorderCrossing: true,
    neighborCountry: 'MOI / Abha–Jazan',
  },
  {
    code: 'BRD-TWL',
    nameEn: 'Al-Tuwal Border — Yemen',
    nameAr: 'منفذ الطوال — اليمن',
    region: 'Southern',
    isBorderCrossing: true,
    neighborCountry: 'Yemen',
  },
  {
    code: 'BRD-WDA',
    nameEn: 'Al-Wadiah Border — Yemen',
    nameAr: 'منفذ الوديعة — اليمن',
    region: 'Southern',
    isBorderCrossing: true,
    neighborCountry: 'Yemen',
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
export const KSA_CHECKPOINTS = UMRAH_CHECKPOINTS;
export const KSA_BORDER_CROSSINGS = UMRAH_CHECKPOINTS;
export const KSA_STANDARD_CORRIDORS = UMRAH_STANDARD_CORRIDORS;

// ---------------------------------------------------------------------------
// Smart Dynamic Bilingual Checkpoint Resolver
// ---------------------------------------------------------------------------

const CHECKPOINT_BY_CODE = new Map<string, KsaLocation>(
  UMRAH_CHECKPOINTS.map((c) => [c.code, c])
);

type CanonicalHub =
  | 'jeddah_airport'
  | 'jeddah'
  | 'makkah'
  | 'madinah_airport'
  | 'madinah'
  | 'taif_hada'
  | 'taif'
  | 'rabigh'
  | 'lith'
  | 'qunfudhah'
  | 'badr'
  | 'yanbu'
  | 'khaybar'
  | 'alula'
  | 'riyadh'
  | 'kharj'
  | 'majmaah'
  | 'qassim'
  | 'wadi_dawasir'
  | 'dammam'
  | 'jubail'
  | 'ahsa'
  | 'hafr_batin'
  | 'tabuk'
  | 'hail'
  | 'sakaka'
  | 'arar'
  | 'abha'
  | 'baha'
  | 'jazan'
  | 'najran'
  | 'bahrain'
  | 'qatar'
  | 'uae'
  | 'kuwait'
  | 'jordan'
  | 'yemen';

function normalizeLocationText(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip Arabic diacritics
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectCanonicalHub(raw: string): CanonicalHub | null {
  const s = normalizeLocationText(raw);
  if (!s) return null;

  // Border / neighbor country intents first
  if (/(bahrain|causeway|البحرين|جسر الملك فهد)/.test(s)) return 'bahrain';
  if (/(qatar|salwa|قطر|سلوي)/.test(s)) return 'qatar';
  if (/(uae|emirates|dubai|abu dhabi|batha|الامارات|دبي|ابوظبي|البطحاء)/.test(s)) return 'uae';
  if (/(kuwait|khafji|nuwaiseeb|ruqi|الكويت|الخفجي|الرقعي)/.test(s)) return 'kuwait';
  if (/(jordan|amman|halat ammar|hadithah|الاردن|عمان|حاله عمار|الحديثه)/.test(s)) return 'jordan';
  if (/(yemen|tuwal|wadiah|اليمن|الطوال|الوديعه)/.test(s)) return 'yemen';

  // Airports (specific before city)
  if (/(kaia|king abdulaziz|jeddah airport|مطار جده|مطار الملك عبدالعزيز|صاله الحج)/.test(s)) {
    return 'jeddah_airport';
  }
  if (/(madinah airport|medina airport|prince mohammad|مطار المدينه|مطار الامير محمد)/.test(s)) {
    return 'madinah_airport';
  }

  // Makkah Region
  if (/(makkah|mecca|makka|haram|arafat|mina|muzdalifah|مكه|الحرم|عرفات|مني|مزدلفه)/.test(s)) {
    return 'makkah';
  }
  if (/(jeddah|jiddah|jedda|جده|ميناء جده)/.test(s)) return 'jeddah';
  if (/(al hada|hada|al kar|الهدا|الكر)/.test(s)) return 'taif_hada';
  if (/(taif|ta ef|qarn|al sail|الطائف|الطايف|قرن المنازل|السيل)/.test(s)) return 'taif';
  if (/(rabigh|juhfah|رابغ|الجحفه)/.test(s)) return 'rabigh';
  if (/(al lith|lith|الليث)/.test(s)) return 'lith';
  if (/(qunfudhah|qunfudah|القنفذه)/.test(s)) return 'qunfudhah';

  // Madinah Region
  if (/(madinah|medina|madina|nabawi|quba|uhud|المدينه|النبوي|قباء|احد)/.test(s)) {
    return 'madinah';
  }
  if (/(yanbu|yanbo|ينبع)/.test(s)) return 'yanbu';
  if (/(badr|بدر)/.test(s)) return 'badr';
  if (/(khaybar|khaibar|خيبر)/.test(s)) return 'khaybar';
  if (/(al ula|alula|العلا)/.test(s)) return 'alula';

  // Central Region
  if (/(riyadh|ruh|king khalid|الرياض|مطار الملك خالد)/.test(s)) return 'riyadh';
  if (/(kharj|الخرج)/.test(s)) return 'kharj';
  if (/(majmaah|majma a|المجمعه)/.test(s)) return 'majmaah';
  if (/(qassim|qasim|buraidah|buraydah|unaizah|القصيم|بريده|عنيزه)/.test(s)) return 'qassim';
  if (/(wadi al dawasir|dawasir|وادي الدواسر)/.test(s)) return 'wadi_dawasir';

  // Eastern Region
  if (/(dammam|khobar|dhahran|الدمام|الخبر|الظهران)/.test(s)) return 'dammam';
  if (/(jubail|الجبيل)/.test(s)) return 'jubail';
  if (/(ahsa|hofuf|hufuf|الاحساء|الهفوف)/.test(s)) return 'ahsa';
  if (/(hafr|batin|حفر الباطن)/.test(s)) return 'hafr_batin';

  // Northern Region
  if (/(tabuk|tabouk|تبوك)/.test(s)) return 'tabuk';
  if (/(hail|ha il|حائل|حايل)/.test(s)) return 'hail';
  if (/(sakaka|jawf|jouf|سكاكا|الجوف)/.test(s)) return 'sakaka';
  if (/(arar|عرعر)/.test(s)) return 'arar';

  // Southern Region
  if (/(abha|khamis|mushait|asir|ابها|خميس مشيط|عسير)/.test(s)) return 'abha';
  if (/(baha|bahah|الباحه)/.test(s)) return 'baha';
  if (/(jazan|jizan|جازان|جيزان)/.test(s)) return 'jazan';
  if (/(najran|نجران)/.test(s)) return 'najran';

  return null;
}

function getHubRegion(hub: CanonicalHub): 'makkah' | 'madinah' | 'central' | 'eastern' | 'northern' | 'southern' {
  switch (hub) {
    case 'jeddah_airport':
    case 'jeddah':
    case 'makkah':
    case 'taif_hada':
    case 'taif':
    case 'rabigh':
    case 'lith':
    case 'qunfudhah':
      return 'makkah';
    case 'madinah_airport':
    case 'madinah':
    case 'badr':
    case 'yanbu':
    case 'khaybar':
    case 'alula':
      return 'madinah';
    case 'riyadh':
    case 'kharj':
    case 'majmaah':
    case 'qassim':
    case 'wadi_dawasir':
      return 'central';
    case 'dammam':
    case 'jubail':
    case 'ahsa':
    case 'hafr_batin':
    case 'bahrain':
    case 'qatar':
    case 'uae':
    case 'kuwait':
      return 'eastern';
    case 'tabuk':
    case 'hail':
    case 'sakaka':
    case 'arar':
    case 'jordan':
      return 'northern';
    case 'abha':
    case 'baha':
    case 'jazan':
    case 'najran':
    case 'yemen':
      return 'southern';
  }
}

function codesToCheckpoints(codes: string[]): KsaLocation[] {
  const out: KsaLocation[] = [];
  const seen = new Set<string>();
  for (const code of codes) {
    if (seen.has(code)) continue;
    const cp = CHECKPOINT_BY_CODE.get(code);
    if (cp) {
      seen.add(code);
      out.push(cp);
    }
  }
  return out;
}

/**
 * Deterministic bilingual route-matching engine that resolves the ordered
 * real-world Saudi MOI, TGA, Miqat, and Border checkpoints for ANY preset or
 * custom origin/destination pair in English or Arabic.
 */
export function resolveCheckpointsForRoute(
  origin: string,
  destination: string
): KsaLocation[] {
  const from = detectCanonicalHub(origin);
  const to = detectCanonicalHub(destination);

  if (!from && !to) return [];
  if (from && to && from === to) return [];

  const pair = (a: CanonicalHub, b: CanonicalHub) =>
    (from === a && to === b) || (from === b && to === a);

  // Direct intra-Madinah airport shuttle (no highway checkpoint)
  if (pair('madinah_airport', 'madinah')) {
    return [];
  }

  // International & GCC border destinations/origins
  if (from === 'bahrain' || to === 'bahrain') {
    return codesToCheckpoints(['BRD-KFC', 'CHK-SAD']);
  }
  if (from === 'qatar' || to === 'qatar') {
    return codesToCheckpoints(['BRD-SLW', 'CHK-SAD']);
  }
  if (from === 'uae' || to === 'uae') {
    return codesToCheckpoints(['BRD-BTH', 'CHK-SAD']);
  }
  if (from === 'kuwait' || to === 'kuwait') {
    const kuwaitCodes =
      from === 'hafr_batin' || to === 'hafr_batin'
        ? ['BRD-RQI', 'CHK-ABH']
        : ['BRD-KHF', 'CHK-ABH'];
    return codesToCheckpoints(kuwaitCodes);
  }
  if (from === 'jordan' || to === 'jordan') {
    const jordanCodes =
      from === 'sakaka' || to === 'sakaka' || from === 'arar' || to === 'arar'
        ? ['BRD-HDT']
        : ['BRD-HLM', 'CHK-KHB'];
    return codesToCheckpoints(jordanCodes);
  }
  if (from === 'yemen' || to === 'yemen') {
    const yemenCodes =
      from === 'najran' || to === 'najran'
        ? ['BRD-WDA']
        : ['BRD-TWL', 'CHK-DRB'];
    return codesToCheckpoints(yemenCodes);
  }

  // 1. Jeddah / KAIA <-> Makkah
  if (from === 'jeddah_airport' && to === 'makkah') {
    return codesToCheckpoints(['CHK-SHM', 'CHK-BHR', 'CHK-KAIA']);
  }
  if (from === 'makkah' && to === 'jeddah_airport') {
    return codesToCheckpoints(['CHK-SHM', 'CHK-BHR', 'CHK-KAIA']);
  }
  if (pair('jeddah', 'makkah')) {
    return codesToCheckpoints(['CHK-SHM', 'CHK-BHR']);
  }

  // 2. Makkah <-> Madinah (directional Miqat ordering)
  if (from === 'makkah' && (to === 'madinah' || to === 'madinah_airport')) {
    return codesToCheckpoints(['CHK-NWR', 'CHK-HJR', 'CHK-YTM', 'MQT-DHU']);
  }
  if ((from === 'madinah' || from === 'madinah_airport') && to === 'makkah') {
    return codesToCheckpoints(['MQT-DHU', 'CHK-YTM', 'CHK-HJR', 'CHK-NWR']);
  }

  // 3. Jeddah / KAIA <-> Madinah
  if (
    (from === 'jeddah_airport' || from === 'jeddah') &&
    (to === 'madinah' || to === 'madinah_airport')
  ) {
    return codesToCheckpoints(['CHK-HJR', 'CHK-DHB', 'MQT-JHF', 'CHK-YTM']);
  }
  if (
    (from === 'madinah' || from === 'madinah_airport') &&
    (to === 'jeddah_airport' || to === 'jeddah')
  ) {
    return codesToCheckpoints(['CHK-HJR', 'CHK-YTM', 'MQT-JHF', 'CHK-DHB']);
  }

  // 4. Jeddah / Makkah <-> Rabigh / Yanbu / Badr
  if (
    (from === 'jeddah' || from === 'jeddah_airport' || from === 'makkah') &&
    (to === 'yanbu' || to === 'badr' || to === 'rabigh')
  ) {
    const codes =
      from === 'makkah'
        ? ['CHK-NWR', 'CHK-DHB', 'MQT-JHF', ...(to === 'rabigh' ? [] : ['CHK-BDR'])]
        : ['CHK-DHB', 'MQT-JHF', ...(to === 'rabigh' ? [] : ['CHK-BDR'])];
    return codesToCheckpoints(codes);
  }
  if (
    (from === 'yanbu' || from === 'badr' || from === 'rabigh') &&
    (to === 'jeddah' || to === 'jeddah_airport' || to === 'makkah')
  ) {
    const codes = [
      ...(from === 'rabigh' ? [] : ['CHK-BDR']),
      'MQT-JHF',
      'CHK-DHB',
      ...(to === 'makkah' ? ['CHK-SHM'] : []),
    ];
    return codesToCheckpoints(codes);
  }

  // 5. Madinah <-> Yanbu / Badr
  if (
    (from === 'madinah' || from === 'madinah_airport') &&
    (to === 'yanbu' || to === 'badr')
  ) {
    return codesToCheckpoints(['CHK-FRS', 'CHK-BDR']);
  }
  if (
    (from === 'yanbu' || from === 'badr') &&
    (to === 'madinah' || to === 'madinah_airport')
  ) {
    return codesToCheckpoints(['CHK-BDR', 'CHK-FRS']);
  }

  // 6. Makkah / Jeddah <-> Taif / Al-Hada
  if (
    (from === 'makkah' || from === 'jeddah' || from === 'jeddah_airport') &&
    (to === 'taif' || to === 'taif_hada')
  ) {
    return codesToCheckpoints(
      to === 'taif_hada' ? ['CHK-KAR', 'MQT-QRN'] : ['MQT-QRN', 'CHK-KAR']
    );
  }
  if (
    (from === 'taif' || from === 'taif_hada') &&
    (to === 'makkah' || to === 'jeddah' || to === 'jeddah_airport')
  ) {
    return codesToCheckpoints(
      from === 'taif_hada' ? ['CHK-KAR', 'MQT-QRN'] : ['MQT-QRN', 'CHK-KAR']
    );
  }

  // 7. Riyadh / Central <-> Makkah / Jeddah / Taif
  if (
    (from === 'riyadh' || from === 'kharj' || from === 'qassim' || from === 'majmaah') &&
    (to === 'makkah' || to === 'jeddah' || to === 'jeddah_airport' || to === 'taif' || to === 'taif_hada')
  ) {
    const codes: string[] = [];
    if (from === 'qassim' || from === 'majmaah') codes.push('CHK-GHT');
    codes.push('CHK-QDY', 'MQT-QRN');
    if (to === 'jeddah' || to === 'jeddah_airport') codes.push('CHK-SHM');
    return codesToCheckpoints(codes);
  }
  if (
    (from === 'makkah' || from === 'jeddah' || from === 'jeddah_airport' || from === 'taif' || from === 'taif_hada') &&
    (to === 'riyadh' || to === 'kharj' || to === 'qassim' || to === 'majmaah')
  ) {
    const codes: string[] = ['MQT-QRN', 'CHK-QDY'];
    if (to === 'qassim' || to === 'majmaah') codes.push('CHK-SLB', 'CHK-GHT');
    return codesToCheckpoints(codes);
  }

  // 8. Riyadh <-> Madinah
  if (from === 'riyadh' && (to === 'madinah' || to === 'madinah_airport')) {
    return codesToCheckpoints(['CHK-SLB', 'CHK-GHT', 'CHK-HJR']);
  }
  if ((from === 'madinah' || from === 'madinah_airport') && to === 'riyadh') {
    return codesToCheckpoints(['CHK-HJR', 'CHK-GHT', 'CHK-SLB']);
  }

  // 9. Riyadh <-> Qassim / Majmaah / Hail
  if (
    (from === 'riyadh' || from === 'kharj') &&
    (to === 'qassim' || to === 'majmaah' || to === 'hail')
  ) {
    return codesToCheckpoints(['CHK-SLB', 'CHK-GHT']);
  }
  if (
    (from === 'qassim' || from === 'majmaah' || from === 'hail') &&
    (to === 'riyadh' || to === 'kharj')
  ) {
    return codesToCheckpoints(['CHK-GHT', 'CHK-SLB']);
  }

  // 10. Riyadh <-> Eastern Region (Dammam / Khobar / Jubail / Ahsa / Hafr)
  if (
    (from === 'riyadh' || from === 'kharj') &&
    (to === 'dammam' || to === 'jubail' || to === 'ahsa' || to === 'hafr_batin')
  ) {
    return codesToCheckpoints(
      to === 'jubail' || to === 'hafr_batin' ? ['CHK-SAD', 'CHK-ABH'] : ['CHK-SAD']
    );
  }
  if (
    (from === 'dammam' || from === 'jubail' || from === 'ahsa' || from === 'hafr_batin') &&
    (to === 'riyadh' || to === 'kharj')
  ) {
    return codesToCheckpoints(
      from === 'jubail' || from === 'hafr_batin' ? ['CHK-ABH', 'CHK-SAD'] : ['CHK-SAD']
    );
  }

  // 11. Madinah / Al-Ula / Khaybar <-> Tabuk / Sakaka / Arar
  if (
    (from === 'madinah' || from === 'madinah_airport' || from === 'alula' || from === 'khaybar') &&
    (to === 'tabuk' || to === 'sakaka' || to === 'arar' || to === 'alula' || to === 'khaybar')
  ) {
    return codesToCheckpoints(
      to === 'tabuk' ? ['CHK-KHB', 'BRD-HLM'] : ['CHK-KHB']
    );
  }
  if (
    (from === 'tabuk' || from === 'sakaka' || from === 'arar') &&
    (to === 'madinah' || to === 'madinah_airport' || to === 'alula' || to === 'khaybar' || to === 'makkah' || to === 'jeddah')
  ) {
    const codes = ['CHK-KHB'];
    if (to === 'makkah') codes.push('MQT-DHU', 'CHK-HJR', 'CHK-NWR');
    if (to === 'jeddah') codes.push('CHK-HJR', 'CHK-DHB');
    return codesToCheckpoints(codes);
  }

  // 12. Southern Region (Abha / Baha / Jazan / Najran / Lith / Qunfudhah)
  if (pair('abha', 'jazan') || from === 'jazan' || to === 'jazan') {
    const codes = ['CHK-DRB'];
    if (from === 'makkah' || to === 'makkah') codes.push('CHK-SHM');
    return codesToCheckpoints(codes);
  }

  // Regional fallback for any other valid Saudi city pair
  const fromReg = from ? getHubRegion(from) : null;
  const toReg = to ? getHubRegion(to) : null;
  const fallbackCodes: string[] = [];

  if (to === 'makkah' || from === 'makkah') {
    if (fromReg === 'central' || fromReg === 'eastern' || toReg === 'central' || toReg === 'eastern') {
      fallbackCodes.push('CHK-QDY', 'MQT-QRN');
    } else if (fromReg === 'madinah' || fromReg === 'northern' || toReg === 'madinah' || toReg === 'northern') {
      fallbackCodes.push('MQT-DHU', 'CHK-HJR', 'CHK-NWR');
    } else {
      fallbackCodes.push('CHK-SHM');
    }
  } else if (fromReg === 'eastern' || toReg === 'eastern') {
    fallbackCodes.push('CHK-SAD', 'CHK-ABH');
  } else if (fromReg === 'central' || toReg === 'central') {
    fallbackCodes.push('CHK-QDY', 'CHK-SLB');
  } else if (fromReg === 'northern' || toReg === 'northern') {
    fallbackCodes.push('CHK-KHB');
  } else if (fromReg === 'southern' || toReg === 'southern') {
    fallbackCodes.push('CHK-DRB');
  } else if (fromReg === 'madinah' || toReg === 'madinah') {
    fallbackCodes.push('CHK-HJR');
  } else if (from === 'jeddah_airport' || to === 'jeddah_airport') {
    fallbackCodes.push('CHK-KAIA');
  } else {
    fallbackCodes.push('CHK-SHM');
  }

  return codesToCheckpoints(fallbackCodes);
}

export function resolvePrimaryCheckpointName(
  origin: string,
  destination: string
): string {
  const checkpoints = resolveCheckpointsForRoute(origin, destination);
  return checkpoints[0]?.nameEn ?? '';
}

/**
 * Resolves ordered, deduplicated checkpoints across a primary leg + any extra multi-leg stops.
 */
export function resolveCheckpointsForLegs(
  legs: Array<{ origin: string; destination: string }>
): KsaLocation[] {
  const result: KsaLocation[] = [];
  const seen = new Set<string>();
  for (const leg of legs) {
    if (!leg.origin.trim() || !leg.destination.trim()) continue;
    for (const cp of resolveCheckpointsForRoute(leg.origin, leg.destination)) {
      if (!seen.has(cp.code)) {
        seen.add(cp.code);
        result.push(cp);
      }
    }
  }
  return result;
}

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
