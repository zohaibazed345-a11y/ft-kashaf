'use client';

import * as React from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp } from 'lucide-react';
import type { InspectionChecklist } from '@/db/schema';
import { useLanguage } from '@/components/providers/language-provider';

const INSPECTION_ITEMS: Array<{
  key: keyof InspectionChecklist;
  en: string;
  ar: string;
}> = [
  { key: 'inspFuelGauge', en: 'Fuel Gauge', ar: 'مؤشر الوقود' },
  { key: 'inspTempGauge', en: 'Temperature Gauge', ar: 'مؤشر الحرارة' },
  { key: 'inspOilPressure', en: 'Oil Pressure', ar: 'ضغط الزيت' },
  { key: 'inspEngineLight', en: 'Engine Light OK', ar: 'لمبة المحرك سليمة' },
  { key: 'inspAbsLight', en: 'ABS Light OK', ar: 'لمبة ABS سليمة' },
  { key: 'inspWarningLights', en: 'No Warning Lights', ar: 'لا توجد تحذيرات' },
  { key: 'inspTires', en: 'Tires & Pressure', ar: 'الإطارات والضغط' },
  { key: 'inspHeadlights', en: 'Headlights', ar: 'الأنوار الأمامية' },
  { key: 'inspSignals', en: 'Turn Signals', ar: 'إشارات الانعطاف' },
  { key: 'inspGlassMirrors', en: 'Glass & Mirrors', ar: 'الزجاج والمرايا' },
  { key: 'inspNoLeaks', en: 'No Fluid Leaks', ar: 'لا توجد تسريبات' },
  { key: 'inspFireExtinguisher', en: 'Fire Extinguisher', ar: 'طفاية الحريق' },
  { key: 'inspWarningTriangle', en: 'Warning Triangle', ar: 'مثلث التحذير' },
  { key: 'inspFirstAid', en: 'First Aid Kit', ar: 'حقيبة الإسعافات' },
  { key: 'inspHammer', en: 'Emergency Hammer', ar: 'مطرقة الطوارئ' },
  { key: 'inspSeatbelts', en: 'Seatbelts', ar: 'أحزمة الأمان' },
];

export interface InspectionDrawerProps {
  checklist: InspectionChecklist;
  onChange: (next: InspectionChecklist) => void;
}

export function InspectionDrawer({ checklist, onChange }: InspectionDrawerProps) {
  const { isRtl } = useLanguage();
  const [open, setOpen] = React.useState(false);

  const okCount = INSPECTION_ITEMS.filter((item) => checklist[item.key]).length;
  const allOk = okCount === INSPECTION_ITEMS.length;

  const toggleItem = (key: keyof InspectionChecklist) => {
    onChange({
      ...checklist,
      [key]: !checklist[key],
    });
  };

  return (
    <section
      className={`rounded-2xl border-2 p-4 ${
        allOk
          ? 'border-saudi-green bg-saudi-green-light/60'
          : 'border-amber-500 bg-amber-50'
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex min-h-[56px] w-full items-center justify-between gap-3 text-start"
      >
        <div className="flex items-center gap-3">
          {allOk ? (
            <CheckCircle2 className="h-7 w-7 shrink-0 text-saudi-green" />
          ) : (
            <AlertTriangle className="h-7 w-7 shrink-0 text-amber-600" />
          )}
          <div>
            <p className="text-base font-extrabold text-slate-deep">
              {allOk
                ? isRtl
                  ? 'جميع الـ ١٦ فحصاً للمركبة سليمة ✓'
                  : 'All 16 Inspection Items OK ✓'
                : isRtl
                  ? `${okCount} / ١٦ سليم — توجد ملاحظات`
                  : `${okCount} / 16 OK — Issues Flagged`}
            </p>
            <p className="text-xs font-bold text-slate-600">
              {isRtl ? 'اضغط لتعديل الفحص فقط عند وجود عطل' : 'Tap "Edit Inspection" only if flagging an issue'}
            </p>
          </div>
        </div>
        <span className="flex items-center gap-1 rounded-xl border border-slate-300 bg-surface-pure px-3 py-2 text-xs font-extrabold text-slate-deep">
          <span>{isRtl ? 'تعديل الفحص' : 'Edit'}</span>
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
      </button>

      {open && (
        <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-slate-300 pt-4">
          {INSPECTION_ITEMS.map((item) => {
            const ok = checklist[item.key];
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => toggleItem(item.key)}
                className={`min-h-[56px] rounded-xl border-2 px-3 py-2 text-start text-sm font-extrabold transition-colors ${
                  ok
                    ? 'border-saudi-green bg-surface-pure text-saudi-green-dark'
                    : 'border-red-600 bg-red-50 text-red-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span>{isRtl ? item.ar : item.en}</span>
                  <span>{ok ? '✓' : '✕'}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
