'use client';

import * as React from 'react';
import { AlertCircle, CheckCircle2, Truck, User } from 'lucide-react';
import type { IdentityType } from '@/db/schema';
import { useLanguage } from '@/components/providers/language-provider';
import { Button } from '@/components/ui/button';
import {
  detectIdentityTypeFromNumber,
  validateSaudiIdentity,
} from '@/lib/compliance/ksa-validators';
import {
  formatDualSaudiPlate,
  validateSaudiPlate,
} from '@/lib/compliance/ksa-plates';
import { getCachedMasterData } from '@/lib/offline/offline-store';
import type { KashafWizardDraft } from '@/lib/driver/wizard-draft';

interface CachedVehicle {
  id: string;
  plateNumberEn: string;
  plateNumberAr: string;
  chassisNumber: string;
  sequenceNumber: string;
}

export interface WizardStep1Props {
  draft: KashafWizardDraft;
  onChange: (patch: Partial<KashafWizardDraft>) => void;
  onNext: () => void;
}

const IDENTITY_OPTIONS: IdentityType[] = [
  'IQAMA',
  'NATIONAL_ID',
  'BORDER_NUMBER',
  'PASSPORT',
];

export function WizardStep1({ draft, onChange, onNext }: WizardStep1Props) {
  const { isRtl, t } = useLanguage();
  const [cachedVehicles, setCachedVehicles] = React.useState<CachedVehicle[]>([]);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    void getCachedMasterData<CachedVehicle[]>('vehicles').then((list) => {
      if (Array.isArray(list)) {
        setCachedVehicles(list);
      }
    });
  }, []);

  const handleIdentityNumberChange = (val: string) => {
    const detected = detectIdentityTypeFromNumber(val);
    onChange({
      identityNumber: val,
      ...(detected ? { identityType: detected } : {}),
    });
  };

  const handlePlatePartsChange = (lettersEn: string, digits: string) => {
    const formatted = formatDualSaudiPlate(digits, lettersEn);
    onChange({
      plateLettersEn: lettersEn.toUpperCase(),
      plateDigits: digits,
      plateNumberEn: formatted.plateEn,
      plateNumberAr: formatted.plateAr,
    });
  };

  const handleSelectCachedVehicle = (vehicleId: string) => {
    const found = cachedVehicles.find((v) => v.id === vehicleId);
    if (!found) return;
    onChange({
      vehicleId: found.id,
      plateNumberEn: found.plateNumberEn,
      plateNumberAr: found.plateNumberAr,
      chassisNumber: found.chassisNumber,
      sequenceNumber: found.sequenceNumber,
    });
  };

  const handleValidateAndNext = () => {
    const nextErrors: Record<string, string> = {};

    if (!draft.driverNameAr.trim() && !draft.driverNameEn.trim()) {
      nextErrors.driverName = t('validation.required');
    }

    const idCheck = validateSaudiIdentity(
      draft.identityType,
      draft.identityNumber,
      draft.nationality
    );
    if (!idCheck.valid) {
      nextErrors.identityNumber = t(idCheck.errorKey ?? 'validation.required');
    }

    const plateCheck = validateSaudiPlate(
      draft.plateNumberEn,
      draft.plateNumberAr
    );
    if (!plateCheck.valid) {
      nextErrors.plate = t(plateCheck.errorKey ?? 'validation.invalidPlate');
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length === 0) {
      onNext();
    }
  };

  return (
    <div className="space-y-6">
      {/* Driver Identity Section */}
      <section className="rounded-2xl border-2 border-slate-200 bg-surface-pure p-5">
        <div className="flex items-center gap-3 border-b border-slate-200 pb-3">
          <User className="h-6 w-6 text-saudi-green" />
          <h2 className="text-lg font-extrabold text-slate-deep">
            {isRtl ? 'بيانات السائق والهوية' : 'Driver Identity & License'}
          </h2>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'اسم السائق (عربي)' : 'Driver Name (Arabic)'}
            </label>
            <input
              type="text"
              value={draft.driverNameAr}
              onChange={(e) => onChange({ driverNameAr: e.target.value })}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'اسم السائق (إنجليزي)' : 'Driver Name (English)'}
            </label>
            <input
              type="text"
              value={draft.driverNameEn}
              onChange={(e) => onChange({ driverNameEn: e.target.value })}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>
        </div>

        {errors.driverName && (
          <p className="mt-2 flex items-center gap-1.5 text-sm font-bold text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errors.driverName}</span>
          </p>
        )}

        {/* Identity Type Selector */}
        <div className="mt-4">
          <label className="block text-sm font-bold text-slate-deep">
            {isRtl ? 'نوع الهوية' : 'Identity Document Type'}
          </label>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {IDENTITY_OPTIONS.map((opt) => {
              const selected = draft.identityType === opt;
              const labelKey =
                opt === 'IQAMA'
                  ? 'ksa.iqama'
                  : opt === 'NATIONAL_ID'
                    ? 'ksa.national_id'
                    : opt === 'BORDER_NUMBER'
                      ? 'ksa.border_number'
                      : 'ksa.passport';
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onChange({ identityType: opt })}
                  className={`min-h-[56px] rounded-xl border-2 px-3 py-2 text-xs font-extrabold transition-colors ${
                    selected
                      ? 'border-saudi-green bg-saudi-green text-surface-pure'
                      : 'border-slate-300 bg-surface-muted text-slate-deep hover:border-saudi-green'
                  }`}
                >
                  {t(labelKey)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'رقم الهوية / الإقامة' : 'Identity / Iqama Number'}
            </label>
            <input
              type="text"
              inputMode="numeric"
              value={draft.identityNumber}
              onChange={(e) => handleIdentityNumberChange(e.target.value)}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold tracking-wider text-slate-deep focus:border-saudi-green focus:outline-none"
            />
            {errors.identityNumber && (
              <p className="mt-1.5 flex items-center gap-1.5 text-xs font-bold text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errors.identityNumber}</span>
              </p>
            )}
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'الجنسية' : 'Nationality'}
            </label>
            <input
              type="text"
              value={draft.nationality}
              onChange={(e) => onChange({ nationality: e.target.value })}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Vehicle & Saudi Dual-Language Plate Section */}
      <section className="rounded-2xl border-2 border-slate-200 bg-surface-pure p-5">
        <div className="flex items-center gap-3 border-b border-slate-200 pb-3">
          <Truck className="h-6 w-6 text-saudi-green" />
          <h2 className="text-lg font-extrabold text-slate-deep">
            {isRtl ? 'المركبة واللوحة السعودية' : 'Vehicle & Dual-Language Saudi Plate'}
          </h2>
        </div>

        {cachedVehicles.length > 0 && (
          <div className="mt-4">
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'اختر من مركبات الأسطول المحفوظة' : 'Select Synced Fleet Vehicle'}
            </label>
            <select
              value={draft.vehicleId}
              onChange={(e) => handleSelectCachedVehicle(e.target.value)}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            >
              <option value="">
                {isRtl ? '-- إدخال يدوي --' : '-- Manual Entry --'}
              </option>
              {cachedVehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.plateNumberEn} / {v.plateNumberAr}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'أحرف اللوحة (3 أحرف إنجليزية)' : 'Plate Letters (3 EN Letters)'}
            </label>
            <input
              type="text"
              maxLength={3}
              value={draft.plateLettersEn}
              onChange={(e) =>
                handlePlatePartsChange(e.target.value, draft.plateDigits)
              }
              placeholder="ABC"
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-extrabold uppercase tracking-widest text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'أرقام اللوحة (1 إلى 4 أرقام)' : 'Plate Digits (1–4 Numbers)'}
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={draft.plateDigits}
              onChange={(e) =>
                handlePlatePartsChange(draft.plateLettersEn, e.target.value)
              }
              placeholder="1234"
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-extrabold tracking-widest text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>
        </div>

        {(draft.plateNumberEn || draft.plateNumberAr) && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-saudi-green bg-saudi-green-light px-4 py-3">
            <span className="flex items-center gap-2 text-sm font-extrabold text-saudi-green-dark">
              <CheckCircle2 className="h-5 w-5" />
              {draft.plateNumberEn}
            </span>
            <span className="text-base font-extrabold text-slate-deep" dir="rtl">
              {draft.plateNumberAr}
            </span>
          </div>
        )}

        {errors.plate && (
          <p className="mt-2 flex items-center gap-1.5 text-sm font-bold text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errors.plate}</span>
          </p>
        )}
      </section>

      <Button
        type="button"
        variant="primary"
        onClick={handleValidateAndNext}
        className="w-full"
      >
        {t('wizard.nextStep')}
      </Button>
    </div>
  );
}
