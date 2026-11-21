'use client';

import * as React from 'react';
import { AlertCircle, Package, Save } from 'lucide-react';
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

    if (!draft.cargoDescriptionAr.trim()) {
      nextErrors.cargoDescriptionAr = t('validation.required');
    }

    const weightNum = Number(draft.totalWeightKg);
    if (!draft.totalWeightKg || Number.isNaN(weightNum) || weightNum <= 0) {
      nextErrors.totalWeightKg = t('validation.invalidWeight');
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
          <Package className="h-6 w-6 text-saudi-green" />
          <h2 className="text-lg font-extrabold text-slate-deep">
            {t('wizard.step2_cargo_waybill')}
          </h2>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'وصف الحمولة (عربي - مطلوب)' : 'Cargo Description (Arabic — Required)'}
            </label>
            <textarea
              rows={3}
              dir="rtl"
              value={draft.cargoDescriptionAr}
              onChange={(e) => onChange({ cargoDescriptionAr: e.target.value })}
              className="mt-1.5 w-full rounded-xl border-2 border-slate-300 bg-surface-pure p-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
            {errors.cargoDescriptionAr && (
              <p className="mt-1.5 flex items-center gap-1.5 text-xs font-bold text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errors.cargoDescriptionAr}</span>
              </p>
            )}
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'وصف الحمولة (إنجليزي - اختياري)' : 'Cargo Description (English — Optional)'}
            </label>
            <textarea
              rows={2}
              dir="ltr"
              value={draft.cargoDescriptionEn}
              onChange={(e) => onChange({ cargoDescriptionEn: e.target.value })}
              className="mt-1.5 w-full rounded-xl border-2 border-slate-300 bg-surface-pure p-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-sm font-bold text-slate-deep">
                {t('ksa.total_weight_kg')}
              </label>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.5"
                value={draft.totalWeightKg}
                onChange={(e) => onChange({ totalWeightKg: e.target.value })}
                className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
              />
              {errors.totalWeightKg && (
                <p className="mt-1.5 flex items-center gap-1.5 text-xs font-bold text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{errors.totalWeightKg}</span>
                </p>
              )}
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-deep">
                {isRtl ? 'عدد الطرود / المنصات' : 'Package / Pallet Count'}
              </label>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                value={draft.packageCount}
                onChange={(e) => onChange({ packageCount: e.target.value })}
                className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-deep">
                {t('ksa.seal_number')}
              </label>
              <input
                type="text"
                value={draft.sealNumber}
                onChange={(e) => onChange({ sealNumber: e.target.value })}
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
