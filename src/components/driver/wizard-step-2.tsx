'use client';

import * as React from 'react';
import { AlertCircle, Save, Users } from 'lucide-react';
import type { UmrahTripType } from '@/db/schema';
import { useLanguage } from '@/components/providers/language-provider';
import { Button } from '@/components/ui/button';
import type { KashafWizardDraft } from '@/lib/driver/wizard-draft';

export interface WizardStep2Props {
  draft: KashafWizardDraft;
  onChange: (patch: Partial<KashafWizardDraft>) => void;
  onBack: () => void;
  onSaveDraft: () => Promise<void>;
  onNext: () => void;
}

const TRIP_TYPE_OPTIONS: { value: UmrahTripType; labelEn: string; labelAr: string }[] = [
  { value: 'AIRPORT_PICKUP', labelEn: 'Airport Pickup', labelAr: 'استقبال مطار' },
  { value: 'MAKKAH_MADINAH', labelEn: 'Makkah ↔ Madinah', labelAr: 'مكة ↔ المدينة' },
  { value: 'ZIYARAH', labelEn: 'Ziyarah Tour', labelAr: 'جولة مزارات' },
  { value: 'HARAM_SHUTTLE', labelEn: 'Haram Shuttle', labelAr: 'توصيل الحرم' },
  { value: 'AIRPORT_DROPOFF', labelEn: 'Airport Drop-off', labelAr: 'مغادرة مطار' },
];

export function WizardStep2({
  draft,
  onChange,
  onBack,
  onSaveDraft,
  onNext,
}: WizardStep2Props) {
  const { isRtl, t } = useLanguage();
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);

  const handleValidateAndNext = () => {
    const nextErrors: Record<string, string> = {};

    if (!draft.umrahGroupName.trim()) {
      nextErrors.umrahGroupName = t('validation.required');
    }

    const countNum = Number(draft.mutamerCount);
    if (!draft.mutamerCount || Number.isNaN(countNum) || countNum < 1 || countNum > 70) {
      nextErrors.mutamerCount = t('validation.invalidMutamerCount');
    }

    if (!draft.groupNationality.trim()) {
      nextErrors.groupNationality = t('validation.nationalityRequired');
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length === 0) {
      onNext();
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveDraft();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border-2 border-slate-200 bg-surface-pure p-5">
        <div className="flex items-center gap-3 border-b border-slate-200 pb-3">
          <Users className="h-6 w-6 text-saudi-green" />
          <h2 className="text-lg font-extrabold text-slate-deep">
            {t('wizard.step2_cargo_waybill')}
          </h2>
        </div>

        <div className="mt-4 space-y-4">
          {/* Trip Type Selector */}
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'نوع رحلة العمرة' : 'Umrah Trip Type'}
            </label>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {TRIP_TYPE_OPTIONS.map((opt) => {
                const selected = (draft.tripType || 'AIRPORT_PICKUP') === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onChange({ tripType: opt.value })}
                    className={`min-h-[52px] rounded-xl border-2 px-3 py-2 text-xs font-extrabold transition-colors ${
                      selected
                        ? 'border-saudi-green bg-saudi-green text-surface-pure'
                        : 'border-slate-300 bg-surface-muted text-slate-deep hover:border-saudi-green'
                    }`}
                  >
                    {isRtl ? opt.labelAr : opt.labelEn}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Umrah Group / Agency Name */}
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {t('ksa.umrah_group')} *
            </label>
            <input
              type="text"
              value={draft.umrahGroupName}
              onChange={(e) =>
                onChange({
                  umrahGroupName: e.target.value,
                  cargoDescriptionAr: e.target.value,
                  cargoDescriptionEn: e.target.value,
                })
              }
              placeholder={
                isRtl
                  ? 'مثال: شركة الرحمة للعمرة — فوج ١٤'
                  : 'e.g. Al-Rahmah Umrah Group — Batch 14'
              }
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
            {errors.umrahGroupName && (
              <p className="mt-1.5 flex items-center gap-1.5 text-xs font-bold text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errors.umrahGroupName}</span>
              </p>
            )}
          </div>

          {/* Mutamer Count & Group Nationality */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-bold text-slate-deep">
                {t('ksa.mutamer_count')} *
              </label>
              <input
                type="number"
                inputMode="numeric"
                min="1"
                max="70"
                value={draft.mutamerCount}
                onChange={(e) => onChange({ mutamerCount: e.target.value })}
                placeholder="45"
                className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
              />
              {errors.mutamerCount && (
                <p className="mt-1.5 flex items-center gap-1.5 text-xs font-bold text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{errors.mutamerCount}</span>
                </p>
              )}
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-deep">
                {isRtl ? 'جنسية المعتمرين *' : 'Pilgrim Group Nationality *'}
              </label>
              <input
                type="text"
                value={draft.groupNationality}
                onChange={(e) => onChange({ groupNationality: e.target.value })}
                placeholder={isRtl ? 'مثال: باكستان / إندونيسيا / مصر' : 'e.g. Pakistan / Indonesia / Egypt'}
                className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
              />
              {errors.groupNationality && (
                <p className="mt-1.5 flex items-center gap-1.5 text-xs font-bold text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{errors.groupNationality}</span>
                </p>
              )}
            </div>
          </div>

          {/* Nusuk Permit #, Flight #, Luggage Count */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-sm font-bold text-slate-deep">
                {t('ksa.seal_number')}
              </label>
              <input
                type="text"
                value={draft.nusukPermitNumber}
                onChange={(e) =>
                  onChange({
                    nusukPermitNumber: e.target.value,
                    sealNumber: e.target.value,
                  })
                }
                placeholder="NSK-2026-8841"
                className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-deep">
                {t('ksa.flight_number')}
              </label>
              <input
                type="text"
                value={draft.flightNumber}
                onChange={(e) => onChange({ flightNumber: e.target.value.toUpperCase() })}
                placeholder="SV-735"
                className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold uppercase text-slate-deep focus:border-saudi-green focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-deep">
                {t('ksa.total_weight_kg')}
              </label>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                value={draft.luggageCount}
                onChange={(e) =>
                  onChange({
                    luggageCount: e.target.value,
                    totalWeightKg: e.target.value,
                  })
                }
                placeholder="60"
                className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
              />
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Button type="button" variant="outline" onClick={onBack}>
          {t('wizard.prevStep')}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={saving}
          onClick={() => void handleSave()}
        >
          <Save className="h-5 w-5" />
          <span>{isRtl ? 'حفظ المسودة' : 'Save Draft'}</span>
        </Button>
        <Button type="button" variant="primary" onClick={handleValidateAndNext}>
          {t('wizard.nextStep')}
        </Button>
      </div>
    </div>
  );
}
