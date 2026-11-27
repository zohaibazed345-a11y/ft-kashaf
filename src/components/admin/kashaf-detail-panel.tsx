'use client';

import * as React from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Download,
  Eye,
  FileText,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  Truck,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/components/providers/language-provider';
import {
  formatKashafDateTime,
  getLocalizedLabel,
} from '@/lib/i18n/formatters';
import type { InspectionChecklist } from '@/db/schema';

export interface AdminKashafItem {
  id: string;
  manifestNumber: string;
  status: string;
  originCity: string;
  destinationCity: string;
  borderCrossing: string | null;
  checkpointName?: string | null;
  tripType?: string | null;
  umrahGroupName?: string | null;
  customerName?: string | null;
  tripDate?: string | null;
  tripTime?: string | null;
  hotelName?: string | null;
  flightNumber?: string | null;
  nusukPermitNumber?: string | null;
  operatingCardNumber?: string | null;
  driverCardNumber?: string | null;
  notes?: string | null;
  inspectionChecklist?: InspectionChecklist | null;
  cargoDescriptionAr: string;
  cargoDescriptionEn: string | null;
  totalWeightKg: string;
  sealNumber: string | null;
  sha256Hash: string | null;
  pdfBlobUrl: string | null;
  manifestUrl?: string | null;
  createdAt: string;
  passengers?: Array<{
    fullName: string;
    passportNo: string;
    nationality: string;
    visaType: string;
  }>;
  driver: {
    id: string;
    fullNameAr: string;
    fullNameEn: string;
    identityType: string;
    identityNumber: string;
    nationality: string;
    mobileNumber?: string | null;
    licenseNumber: string;
    licenseExpiryDate: string;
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
}

const INSPECTION_ITEMS: Array<{
  key: keyof InspectionChecklist;
  en: string;
  ar: string;
  ur: string;
}> = [
  { key: 'inspFuelGauge', en: 'Fuel Gauge', ar: 'مؤشر الوقود', ur: 'فیول گیج' },
  { key: 'inspTempGauge', en: 'Temp Gauge', ar: 'مؤشر الحرارة', ur: 'ٹمپریچر گیج' },
  { key: 'inspOilPressure', en: 'Oil Pressure', ar: 'ضغط الزيت', ur: 'آئل پریشر' },
  { key: 'inspEngineLight', en: 'Engine Light', ar: 'لمبة المحرك', ur: 'انجن لائٹ' },
  { key: 'inspAbsLight', en: 'ABS Light', ar: 'لمبة ABS', ur: 'ABS لائٹ' },
  { key: 'inspWarningLights', en: 'Warning Lights', ar: 'أضواء التحذير', ur: 'وارننگ لائٹس' },
  { key: 'inspTires', en: 'Tires', ar: 'الإطارات', ur: 'ٹائرز' },
  { key: 'inspHeadlights', en: 'Headlights', ar: 'المصابيح الأمامية', ur: 'ہیڈ لائٹس' },
  { key: 'inspSignals', en: 'Signals', ar: 'الإشارات', ur: 'انڈیکیٹرز' },
  { key: 'inspGlassMirrors', en: 'Glass & Mirrors', ar: 'الزجاج والمرايا', ur: 'شیشے اور آئینے' },
  { key: 'inspNoLeaks', en: 'No Leaks', ar: 'لا تسريبات', ur: 'کوئی لیکیج نہیں' },
  { key: 'inspFireExtinguisher', en: 'Fire Extinguisher', ar: 'طفاية حريق', ur: 'فائر ایکسٹنگوئشر' },
  { key: 'inspWarningTriangle', en: 'Warning Triangle', ar: 'مثلث تحذير', ur: 'وارننگ ٹرائی اینگل' },
  { key: 'inspFirstAid', en: 'First Aid Kit', ar: 'إسعافات أولية', ur: 'فرسٹ ایڈ کٹ' },
  { key: 'inspHammer', en: 'Safety Hammer', ar: 'مطرقة طوارئ', ur: 'ایمرجنسی ہیمر' },
  { key: 'inspSeatbelts', en: 'Seatbelts', ar: 'أحزمة الأمان', ur: 'سیٹ بیلٹس' },
];

export interface KashafManifestCardProps {
  manifest: AdminKashafItem;
  verifyStatus?: 'VERIFIED' | 'UNVERIFIED';
  onDownloadPdf: (mf: AdminKashafItem) => Promise<void> | void;
  onVerifyHash?: (mf: AdminKashafItem) => Promise<void> | void;
  defaultExpanded?: boolean;
}

export function KashafManifestCard({
  manifest: mf,
  verifyStatus,
  onDownloadPdf,
  onVerifyHash,
  defaultExpanded = false,
}: KashafManifestCardProps) {
  const { locale, isRtl, t } = useLanguage();
  const tr = (ur: string, en: string, ar: string) =>
    locale === 'ar-SA' ? ar : locale === 'ur-PK' ? ur : en;

  const [expanded, setExpanded] = React.useState(defaultExpanded);
  const [downloading, setDownloading] = React.useState(false);

  const passengers = mf.passengers ?? [];
  const customerLabel =
    mf.customerName ||
    mf.umrahGroupName ||
    mf.cargoDescriptionEn ||
    mf.cargoDescriptionAr ||
    '—';
  const checkpointLabel = mf.checkpointName || mf.borderCrossing || null;
  const driverCard =
    mf.driverCardNumber || mf.driver.driverCardNumber || mf.driver.identityNumber || '—';
  const opCard =
    mf.operatingCardNumber || mf.vehicle.operatingCardNumber || '—';
  const pdfLink = mf.pdfBlobUrl || mf.manifestUrl || null;

  const checklist = mf.inspectionChecklist;
  const passedCount = checklist
    ? INSPECTION_ITEMS.filter((item) => checklist[item.key] !== false).length
    : 0;

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await onDownloadPdf(mf);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <article className="overflow-hidden rounded-2xl border-2 border-slate-200 bg-surface-pure shadow-xs transition-colors hover:border-slate-300">
      {/* Compact Header Summary */}
      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p
                className="break-words text-base font-extrabold text-saudi-green-dark sm:text-lg"
                dir="ltr"
              >
                {mf.manifestNumber}
              </p>
              <span className="rounded-full bg-saudi-green-light px-2.5 py-0.5 text-[11px] font-extrabold text-saudi-green-dark">
                {mf.status}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-extrabold text-slate-700">
                <Users className="h-3 w-3" />
                {passengers.length}{' '}
                {tr('مسافر', 'Pax', 'راكب')}
              </span>
            </div>

            <p className="break-words text-sm font-bold text-slate-deep">
              {mf.originCity} → {mf.destinationCity}
              {checkpointLabel ? ` (${checkpointLabel})` : ''}
            </p>

            <p className="break-words text-xs font-semibold text-slate-600">
              {getLocalizedLabel(mf.driver.fullNameAr, mf.driver.fullNameEn, locale)} •{' '}
              <span dir="ltr">{mf.vehicle.plateNumberEn}</span> •{' '}
              {tr('کسٹمر:', 'Customer:', 'العميل:')} {customerLabel} •{' '}
              {mf.tripDate ? `${mf.tripDate}${mf.tripTime ? ` ${mf.tripTime}` : ''}` : formatKashafDateTime(mf.createdAt, locale)}
            </p>
          </div>

          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl border-2 border-[#162657] bg-[#EEF2FF] px-3.5 text-xs font-extrabold text-[#162657] hover:bg-[#162657] hover:text-white"
          >
            <Eye className="h-4 w-4" />
            <span>
              {expanded
                ? tr('تفصیل چھپائیں', 'Hide Details', 'إخفاء التفاصيل')
                : tr('مکمل کشف دیکھیں', 'View Full Kashaf', 'عرض الكشف الكامل')}
            </span>
            <ChevronDown
              className={`h-4 w-4 transition-transform duration-200 ${
                expanded ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>

        {/* Action Row */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
          <Button
            type="button"
            variant="outline"
            disabled={downloading}
            onClick={() => void handleDownload()}
          >
            <Download className="h-4 w-4 text-saudi-green" />
            <span>
              {downloading
                ? tr('PDF بن رہی ہے...', 'Preparing PDF...', 'جاري التحضير...')
                : pdfLink
                  ? tr('کشف PDF دیکھیں / ڈاؤن لوڈ', 'View / Download PDF', 'عرض / تحميل PDF')
                  : t('admin.export_pdf')}
            </span>
          </Button>

          {onVerifyHash && (
            <Button
              type="button"
              variant="outline"
              onClick={() => void onVerifyHash(mf)}
            >
              <ShieldCheck className="h-4 w-4 text-saudi-green" />
              <span>
                {isRtl ? 'تحقق من SHA-256' : 'Verify SHA-256'}
              </span>
            </Button>
          )}

          {verifyStatus === 'VERIFIED' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-saudi-green px-3 py-1 text-xs font-extrabold text-surface-pure">
              <CheckCircle2 className="h-4 w-4" />
              {tr('تصدیق شدہ', 'VERIFIED', 'موثّق')}
            </span>
          )}

          {verifyStatus === 'UNVERIFIED' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-offline-amber px-3 py-1 text-xs font-extrabold text-surface-pure">
              <ShieldAlert className="h-4 w-4" />
              {tr('غیر تصدیق شدہ', 'UNVERIFIED', 'غير موثّق')}
            </span>
          )}
        </div>
      </div>

      {/* Expandable Full Kashaf Details Drawer */}
      {expanded && (
        <div className="space-y-4 border-t-2 border-slate-200 bg-[#F8FAFC] p-4 sm:p-5">
          {/* 3-Column Compliance Summary */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {/* Trip & Customer Info */}
            <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3.5 text-xs space-y-1.5">
              <p className="flex items-center gap-1.5 font-black uppercase tracking-wider text-saudi-green-dark">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span>{tr('سفر اور کسٹمر', 'Trip & Customer', 'الرحلة والعميل')}</span>
              </p>
              <p className="break-words font-extrabold text-slate-deep">
                {customerLabel}
              </p>
              <p className="break-words text-slate-600">
                <span className="font-bold">{tr('روٹ:', 'Route:', 'المسار:')}</span>{' '}
                {mf.originCity} → {mf.destinationCity}
              </p>
              {checkpointLabel && (
                <p className="break-words text-slate-600">
                  <span className="font-bold">
                    {tr('چیک پوائنٹ:', 'Checkpoint:', 'المنفذ:')}
                  </span>{' '}
                  {checkpointLabel}
                </p>
              )}
              <p className="text-slate-600">
                <span className="font-bold">
                  {tr('تاریخ / وقت:', 'Date / Time:', 'التاريخ والوقت:')}
                </span>{' '}
                <span dir="ltr">
                  {mf.tripDate || formatKashafDateTime(mf.createdAt, locale)}
                  {mf.tripTime ? ` • ${mf.tripTime}` : ''}
                </span>
              </p>
              {mf.tripType && (
                <p className="text-slate-600">
                  <span className="font-bold">{tr('قسم:', 'Type:', 'النوع:')}</span>{' '}
                  {mf.tripType}
                </p>
              )}
              {(mf.hotelName || mf.flightNumber || mf.nusukPermitNumber) && (
                <p className="break-words text-slate-600">
                  {mf.hotelName ? `Hotel: ${mf.hotelName} ` : ''}
                  {mf.flightNumber ? `• Flight: ${mf.flightNumber} ` : ''}
                  {mf.nusukPermitNumber ? `• Nusuk: ${mf.nusukPermitNumber}` : ''}
                </p>
              )}
            </div>

            {/* Driver Credentials */}
            <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3.5 text-xs space-y-1.5">
              <p className="flex items-center gap-1.5 font-black uppercase tracking-wider text-[#162657]">
                <UserCheck className="h-3.5 w-3.5 shrink-0" />
                <span>{tr('ڈرائیور کی تفصیلات', 'Driver Details', 'بيانات السائق')}</span>
              </p>
              <p className="break-words font-extrabold text-slate-deep">
                {mf.driver.fullNameEn}
                {mf.driver.fullNameAr ? ` / ${mf.driver.fullNameAr}` : ''}
              </p>
              <p className="text-slate-600">
                <span className="font-bold">{mf.driver.identityType}:</span>{' '}
                <span dir="ltr">{mf.driver.identityNumber}</span>
              </p>
              <p className="text-slate-600">
                <span className="font-bold">{tr('موبائل:', 'Mobile:', 'الجوال:')}</span>{' '}
                <span dir="ltr">{mf.driver.mobileNumber || '—'}</span>
              </p>
              <p className="text-slate-600">
                <span className="font-bold">{tr('لائسنس:', 'License:', 'الرخصة:')}</span>{' '}
                <span dir="ltr">
                  {mf.driver.licenseNumber} ({mf.driver.licenseExpiryDate})
                </span>
              </p>
              <p className="text-slate-600">
                <span className="font-bold">
                  {tr('ڈرائیور کارڈ:', 'Driver Card:', 'بطاقة السائق:')}
                </span>{' '}
                <span dir="ltr">{driverCard}</span>
              </p>
            </div>

            {/* Vehicle Credentials */}
            <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3.5 text-xs space-y-1.5">
              <p className="flex items-center gap-1.5 font-black uppercase tracking-wider text-[#F47C20]">
                <Truck className="h-3.5 w-3.5 shrink-0" />
                <span>{tr('گاڑی کی تفصیلات', 'Vehicle Details', 'بيانات المركبة')}</span>
              </p>
              <p className="break-words font-extrabold text-slate-deep">
                <span dir="ltr">{mf.vehicle.plateNumberEn}</span> •{' '}
                <span dir="rtl">{mf.vehicle.plateNumberAr}</span>
              </p>
              <p className="break-words text-slate-600">
                <span className="font-bold">{tr('ماڈل:', 'Model:', 'الموديل:')}</span>{' '}
                {mf.vehicle.vehicleModel || 'Umrah Fleet'} ({mf.vehicle.plateType})
              </p>
              <p className="text-slate-600">
                <span className="font-bold">
                  {tr('آپریٹنگ کارڈ:', 'Operating Card:', 'بطاقة التشغيل:')}
                </span>{' '}
                <span dir="ltr">{opCard}</span>
              </p>
              <p className="break-all text-slate-600">
                <span className="font-bold">VIN:</span>{' '}
                <span dir="ltr">{mf.vehicle.chassisNumber}</span>
              </p>
              <p className="text-slate-600">
                <span className="font-bold">{tr('تسلسلی نمبر:', 'Seq:', 'التسلسلي:')}</span>{' '}
                <span dir="ltr">{mf.vehicle.sequenceNumber}</span>
              </p>
            </div>
          </div>

          {/* 16-Point Vehicle Safety Inspection Checklist */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-slate-deep">
                <ClipboardCheck className="h-4 w-4 text-saudi-green" />
                <span>
                  {tr(
                    '16 نکاتی گاڑی سیفٹی معائنہ',
                    '16-Point Vehicle Safety Inspection',
                    'فحص سلامة المركبة (١٦ نقطة)'
                  )}
                </span>
              </p>
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-800">
                {checklist
                  ? `${passedCount}/16 ${tr('پاس', 'Passed', 'ناجح')}`
                  : tr('ریکارڈ نہیں', 'Not Recorded', 'غير مسجل')}
              </span>
            </div>

            {checklist && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {INSPECTION_ITEMS.map((item) => {
                  const ok = checklist[item.key] !== false;
                  const label =
                    locale === 'ar-SA'
                      ? item.ar
                      : locale === 'ur-PK'
                        ? item.ur
                        : item.en;
                  return (
                    <span
                      key={item.key}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold ${
                        ok
                          ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                          : 'bg-red-50 text-red-800 ring-1 ring-red-200'
                      }`}
                    >
                      {ok ? (
                        <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-600" />
                      ) : (
                        <XCircle className="h-3 w-3 shrink-0 text-red-600" />
                      )}
                      <span>{label}</span>
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          {/* Complete Passenger Table */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-slate-deep">
              <Users className="h-4 w-4 text-[#162657]" />
              <span>
                {tr(
                  `مسافروں کی مکمل فہرست (${passengers.length})`,
                  `Complete Passenger Manifest (${passengers.length})`,
                  `كشف الركاب الكامل (${passengers.length})`
                )}
              </span>
            </p>

            {passengers.length === 0 ? (
              <p className="mt-2 text-xs font-semibold text-slate-500">
                {tr(
                  'اس کشف میں کوئی مسافر درج نہیں۔',
                  'No passengers recorded on this Kashaf manifest.',
                  'لا يوجد ركاب مسجلون في هذا الكشف.'
                )}
              </p>
            ) : (
              <div className="mt-2.5 w-full max-w-full overflow-x-auto">
                <table className="w-full min-w-[480px] border-collapse text-start text-xs">
                  <thead>
                    <tr className="border-b-2 border-slate-200 font-extrabold uppercase text-slate-500">
                      <th className="whitespace-nowrap py-2 pe-3 text-start">#</th>
                      <th className="whitespace-nowrap py-2 pe-3 text-start">
                        {tr('مکمل نام', 'Full Name', 'الاسم الكامل')}
                      </th>
                      <th className="whitespace-nowrap py-2 pe-3 text-start">
                        {tr('پاسپورٹ / شناخت', 'Passport / ID', 'رقم الجواز')}
                      </th>
                      <th className="whitespace-nowrap py-2 pe-3 text-start">
                        {tr('قومیت', 'Nationality', 'الجنسية')}
                      </th>
                      <th className="whitespace-nowrap py-2 text-start">
                        {tr('ویزا کی قسم', 'Visa Type', 'نوع التأشيرة')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {passengers.map((p, idx) => (
                      <tr key={`${mf.id}-pax-${idx}`} className="hover:bg-slate-50">
                        <td className="whitespace-nowrap py-2 pe-3 font-bold text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-2 pe-3 font-extrabold text-slate-deep">
                          {p.fullName}
                        </td>
                        <td className="whitespace-nowrap py-2 pe-3 font-bold text-[#162657]" dir="ltr">
                          {p.passportNo}
                        </td>
                        <td className="whitespace-nowrap py-2 pe-3 font-semibold text-slate-700">
                          {p.nationality}
                        </td>
                        <td className="whitespace-nowrap py-2">
                          <span className="rounded-md bg-saudi-green-light px-2 py-0.5 text-[11px] font-extrabold text-saudi-green-dark">
                            {p.visaType}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Notes & SHA-256 Hash Footer */}
          {(mf.notes || mf.sha256Hash) && (
            <div className="grid gap-3 sm:grid-cols-2">
              {mf.notes && (
                <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                  <p className="flex items-center gap-1.5 font-black uppercase text-slate-500">
                    <FileText className="h-3.5 w-3.5" />
                    <span>{tr('نوٹس', 'Notes', 'ملاحظات')}</span>
                  </p>
                  <p className="mt-1 break-words font-semibold text-slate-700">
                    {mf.notes}
                  </p>
                </div>
              )}
              {mf.sha256Hash && (
                <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                  <p className="font-black uppercase text-slate-500">SHA-256 Hash</p>
                  <p className="mt-1 break-all font-mono text-[11px] font-bold text-slate-700" dir="ltr">
                    {mf.sha256Hash}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
