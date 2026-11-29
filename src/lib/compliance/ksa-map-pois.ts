export type KsaPoiKind = 'HUB' | 'CHECKPOINT' | 'MIQAT' | 'BORDER';

export interface KsaMapPoi {
  code: string;
  kind: KsaPoiKind;
  nameEn: string;
  nameAr: string;
  nameUr: string;
  region: string;
  lat: number;
  lng: number;
}

/**
 * Curated real-world coordinates for major Saudi hubs, holy sites, airports,
 * Miqats, and authentic MOI/TGA/Border checkpoints for the Live Fleet Command Map.
 */
export const KSA_MAP_POIS: ReadonlyArray<KsaMapPoi> = [
  // Makkah Region Hubs & Checkpoints
  {
    code: 'KAIA-JED',
    kind: 'HUB',
    nameEn: 'Jeddah Airport (KAIA)',
    nameAr: 'مطار الملك عبدالعزيز الدولي (جدة)',
    nameUr: 'جدہ ایئرپورٹ (KAIA)',
    region: 'Makkah',
    lat: 21.6796,
    lng: 39.1565,
  },
  {
    code: 'JED-CTY',
    kind: 'HUB',
    nameEn: 'Jeddah City',
    nameAr: 'مدينة جدة',
    nameUr: 'جدہ شہر',
    region: 'Makkah',
    lat: 21.4858,
    lng: 39.1925,
  },
  {
    code: 'MKH-HRM',
    kind: 'HUB',
    nameEn: 'Makkah Haram & Hotels',
    nameAr: 'مكة المكرمة — الحرم والفنادق',
    nameUr: 'مکہ مکرمہ — حرم اور ہوٹلز',
    region: 'Makkah',
    lat: 21.4225,
    lng: 39.8262,
  },
  {
    code: 'CP-SHUMAISI',
    kind: 'CHECKPOINT',
    nameEn: 'Al-Shumaisi Checkpoint (Jeddah–Makkah)',
    nameAr: 'نقطة تفتيش الشميسي (جدة — مكة)',
    nameUr: 'الشمسی چیک پوسٹ (جدہ–مکہ)',
    region: 'Makkah',
    lat: 21.4481,
    lng: 39.6352,
  },
  {
    code: 'CP-AL-JUMUM',
    kind: 'CHECKPOINT',
    nameEn: 'Al-Jumum / Al-Nawariyah Checkpoint',
    nameAr: 'نقطة تفتيش الجموم / النوارية',
    nameUr: 'الجموم / النواریہ چیک پوسٹ',
    region: 'Makkah',
    lat: 21.6169,
    lng: 39.6981,
  },
  {
    code: 'CP-AL-KAR',
    kind: 'CHECKPOINT',
    nameEn: 'Al-Kar / Al-Hada Checkpoint (Makkah–Taif)',
    nameAr: 'نقطة تفتيش الكر — الهدا (مكة — الطائف)',
    nameUr: 'الکر / الہدا چیک پوسٹ (مکہ–طائف)',
    region: 'Makkah',
    lat: 21.3584,
    lng: 40.2175,
  },
  {
    code: 'TIF-MQT',
    kind: 'MIQAT',
    nameEn: 'Miqat Qarn Al-Manazil (Al-Sail Al-Kabir)',
    nameAr: 'ميقات قرن المنازل (السيل الكبير)',
    nameUr: 'میقات قرن المنازل (السیل الکبیر)',
    region: 'Makkah',
    lat: 21.6228,
    lng: 40.4222,
  },
  {
    code: 'TIF-CTY',
    kind: 'HUB',
    nameEn: 'Taif City',
    nameAr: 'الطائف',
    nameUr: 'طائف شہر',
    region: 'Makkah',
    lat: 21.2703,
    lng: 40.4158,
  },
  {
    code: 'RBG-CTY',
    kind: 'CHECKPOINT',
    nameEn: 'Rabigh Highway Checkpoint',
    nameAr: 'نقطة تفتيش رابغ (طريق الهجرة)',
    nameUr: 'رابغ ہائی وے چیک پوسٹ',
    region: 'Makkah',
    lat: 22.7986,
    lng: 39.0349,
  },

  // Madinah Region Hubs & Checkpoints
  {
    code: 'MED-HRM',
    kind: 'HUB',
    nameEn: 'Madinah Prophet’s Mosque & Hotels',
    nameAr: 'المدينة المنورة — المسجد النبوي والفنادق',
    nameUr: 'مدینہ منورہ — مسجد نبوی اور ہوٹلز',
    region: 'Madinah',
    lat: 24.4672,
    lng: 39.6112,
  },
  {
    code: 'MED-APT',
    kind: 'HUB',
    nameEn: 'Madinah Airport (MED)',
    nameAr: 'مطار الأمير محمد بن عبدالعزيز (المدينة)',
    nameUr: 'مدینہ ایئرپورٹ (MED)',
    region: 'Madinah',
    lat: 24.5534,
    lng: 39.7051,
  },
  {
    code: 'MQT-ABYAR-ALI',
    kind: 'MIQAT',
    nameEn: 'Miqat Dhul-Hulayfah (Abyar Ali)',
    nameAr: 'ميقات ذو الحليفة (أبيار علي)',
    nameUr: 'میقات ذوالحلیفہ (ابیار علی)',
    region: 'Madinah',
    lat: 24.4136,
    lng: 39.5428,
  },
  {
    code: 'CP-YUTAMAH',
    kind: 'CHECKPOINT',
    nameEn: 'Al-Yutamah Checkpoint (Hijrah Highway)',
    nameAr: 'نقطة تفتيش اليتمة (طريق الهجرة)',
    nameUr: 'الیتمہ چیک پوسٹ (ہجرہ ہائی وے)',
    region: 'Madinah',
    lat: 23.8165,
    lng: 39.6442,
  },
  {
    code: 'CP-AL-AKHAL',
    kind: 'CHECKPOINT',
    nameEn: 'Al-Akhal Checkpoint (Hijrah Highway)',
    nameAr: 'نقطة تفتيش الأكحل (طريق الهجرة)',
    nameUr: 'الاکحل چیک پوسٹ (ہجرہ ہائی وے)',
    region: 'Madinah',
    lat: 23.2261,
    lng: 39.7795,
  },
  {
    code: 'BDR-CTY',
    kind: 'HUB',
    nameEn: 'Badr',
    nameAr: 'بدر',
    nameUr: 'بدر',
    region: 'Madinah',
    lat: 23.7829,
    lng: 38.7905,
  },
  {
    code: 'YNB-CTY',
    kind: 'HUB',
    nameEn: 'Yanbu',
    nameAr: 'ينبع',
    nameUr: 'ینبع',
    region: 'Madinah',
    lat: 24.0895,
    lng: 38.0618,
  },
  {
    code: 'ULA-CTY',
    kind: 'HUB',
    nameEn: 'Al-Ula',
    nameAr: 'العلا',
    nameUr: 'العلا',
    region: 'Madinah',
    lat: 26.6085,
    lng: 37.9232,
  },

  // Riyadh & Central Region
  {
    code: 'RUH-CTY',
    kind: 'HUB',
    nameEn: 'Riyadh City',
    nameAr: 'الرياض',
    nameUr: 'ریاض شہر',
    region: 'Riyadh',
    lat: 24.7136,
    lng: 46.6753,
  },
  {
    code: 'RUH-APT',
    kind: 'HUB',
    nameEn: 'Riyadh Airport (KKIA)',
    nameAr: 'مطار الملك خالد الدولي (الرياض)',
    nameUr: 'ریاض ایئرپورٹ (KKIA)',
    region: 'Riyadh',
    lat: 24.9576,
    lng: 46.6988,
  },
  {
    code: 'CP-QIDDIYA',
    kind: 'CHECKPOINT',
    nameEn: 'Al-Qiddiya / Makkah Road Checkpoint',
    nameAr: 'نقطة تفتيش القدية (طريق الرياض — مكة)',
    nameUr: 'القدیہ چیک پوسٹ (ریاض–مکہ روڈ)',
    region: 'Riyadh',
    lat: 24.5762,
    lng: 46.3292,
  },
  {
    code: 'NUF-LIC',
    kind: 'HUB',
    nameEn: 'Nufi (TGA License Hub)',
    nameAr: 'نفي (مركز ترخيص النقل)',
    nameUr: 'نفی (TGA لائسنس مرکز)',
    region: 'Riyadh',
    lat: 25.1333,
    lng: 43.8833,
  },
  {
    code: 'ELQ-CTY',
    kind: 'HUB',
    nameEn: 'Buraidah / Qassim',
    nameAr: 'بريدة — القصيم',
    nameUr: 'بریدہ / قصیم',
    region: 'Qassim',
    lat: 26.326,
    lng: 43.975,
  },

  // Eastern Province & Border Crossings
  {
    code: 'DMM-CTY',
    kind: 'HUB',
    nameEn: 'Dammam / Al-Khobar',
    nameAr: 'الدمام — الخبر',
    nameUr: 'دمام / الخبر',
    region: 'Eastern',
    lat: 26.4207,
    lng: 50.0888,
  },
  {
    code: 'BRD-KFC',
    kind: 'BORDER',
    nameEn: 'King Fahd Causeway (Bahrain Border)',
    nameAr: 'جسر الملك فهد (منفذ البحرين)',
    nameUr: 'کنگ فہد کاز وے (بحرین بارڈر)',
    region: 'Eastern',
    lat: 26.1846,
    lng: 50.3269,
  },
  {
    code: 'BRD-BATHA',
    kind: 'BORDER',
    nameEn: 'Al-Batha Border (UAE)',
    nameAr: 'منفذ البطحاء (الإمارات)',
    nameUr: 'البطحاء بارڈر (یو اے ای)',
    region: 'Eastern',
    lat: 24.1322,
    lng: 51.5764,
  },
  {
    code: 'BRD-HADITHA',
    kind: 'BORDER',
    nameEn: 'Al-Haditha Border (Jordan)',
    nameAr: 'منفذ الحديثة (الأردن)',
    nameUr: 'الحدیثہ بارڈر (اردن)',
    region: 'Al-Jouf',
    lat: 31.4547,
    lng: 37.1456,
  },
  {
    code: 'BRD-HALAT-AMMAR',
    kind: 'BORDER',
    nameEn: 'Halat Ammar Border (Jordan)',
    nameAr: 'منفذ حالة عمار (الأردن)',
    nameUr: 'حالت عمار بارڈر (اردن)',
    region: 'Tabuk',
    lat: 29.1583,
    lng: 36.0736,
  },

  // Northern & Southern Hubs
  {
    code: 'TUU-CTY',
    kind: 'HUB',
    nameEn: 'Tabuk',
    nameAr: 'تبوك',
    nameUr: 'تبوک',
    region: 'Tabuk',
    lat: 28.3838,
    lng: 36.555,
  },
  {
    code: 'HAS-CTY',
    kind: 'HUB',
    nameEn: 'Hail',
    nameAr: 'حائل',
    nameUr: 'حائل',
    region: 'Hail',
    lat: 27.5114,
    lng: 41.7208,
  },
  {
    code: 'AHB-CTY',
    kind: 'HUB',
    nameEn: 'Abha / Khamis Mushait',
    nameAr: 'أبها — خميس مشيط',
    nameUr: 'ابہا / خمیس مشیط',
    region: 'Asir',
    lat: 18.2164,
    lng: 42.5053,
  },
  {
    code: 'GIZ-CTY',
    kind: 'HUB',
    nameEn: 'Jazan',
    nameAr: 'جازان',
    nameUr: 'جازان',
    region: 'Jazan',
    lat: 16.8892,
    lng: 42.5511,
  },
];

const EARTH_RADIUS_KM = 6371;

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearestKsaPoi(
  lat: number,
  lng: number
): { poi: KsaMapPoi; distanceKm: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  let best: { poi: KsaMapPoi; distanceKm: number } | null = null;
  for (const poi of KSA_MAP_POIS) {
    const distanceKm = haversineDistanceKm(lat, lng, poi.lat, poi.lng);
    if (!best || distanceKm < best.distanceKm) {
      best = { poi, distanceKm };
    }
  }
  return best;
}
