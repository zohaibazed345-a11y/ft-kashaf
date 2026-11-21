'use client';

import * as React from 'react';
import { AlertCircle, MapPinned, Route } from 'lucide-react';
import { useLanguage } from '@/components/providers/language-provider';
import { Button } from '@/components/ui/button';
import {
  KSA_BORDER_CROSSINGS,
  KSA_CITIES,
  KSA_STANDARD_CORRIDORS,
  generateKashafManifestNumber,
} from '@/lib/compliance/ksa-corridors';
import { getLocalizedLabel } from '@/lib/i18n/formatters';
import type { KashafWizardDraft } from '@/lib/driver/wizard-draft';

export interface WizardStep3Props {
  draft: KashafWizardDraft;
  onChange: (patch: Partial<KashafWizardDraft>) => void;
  onBack: () => void;
  onNext: () => void;
}

export function WizardStep3({
  draft,
  onChange,
  onBack,
  onNext,
}: WizardStep3Props) {
  const { locale, isRtl, t } = useLanguage();
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!draft.manifestNumber) {
      onChange({ manifestNumber: generateKashafManifestNumber() });
    }
  }, [draft.manifestNumber, onChange]);

  const handleSelectCorridor = (corridorId: string) => {
    const corridor = KSA_STANDARD_CORRIDORS.find((c) => c.id === corridorId);
    if (!corridor) return;
    setError(null);
    onChange({
      originCity: corridor.originCity,
      destinationCity: corridor.destinationCity,
      borderCrossing: corridor.borderCrossing ?? '',
      checkpointName: corridor.borderCrossing ?? '',
    });
  };

  const handleValidateAndNext = () => {
    if (!draft.originCity || !draft.destinationCity) {
      setError(
        isRtl
          ? 'يرجى تحديد مدينة الانطلاق ومدينة الوصول.'
          : 'Please select both origin and destination cities.'
      );
      return;
    }
    if (draft.originCity === draft.destinationCity) {
      setError(
        isRtl
          ? 'يجب أن تختلف مدينة الوصول عن مدينة الانطلاق.'
          : 'Destination city must be different from origin city.'
      );
      return;
    }
    setError(null);
    onNext();
  };

  return (
    <div className="space-y-6">
      {/* Quick Standard KSA Corridors */}
      <section className="rounded-2xl border-2 border-slate-200 bg-surface-pure p-5">
        <div className="flex items-center gap-3 border-b border-slate-200 pb-3">
          <Route className="h-6 w-6 text-saudi-green" />
          <h2 className="text-lg font-extrabold text-slate-deep">
            {isRtl ? 'مسارات العمرة المعتمدة' : 'Standard Umrah Transport Corridors'}
          </h2>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {KSA_STANDARD_CORRIDORS.map((cor) => {
            const active =
              draft.originCity === cor.originCity &&
              draft.destinationCity === cor.destinationCity;
            return (
              <button
                key={cor.id}
                type="button"
                onClick={() => handleSelectCorridor(cor.id)}
                className={`min-h-[56px] rounded-xl border-2 px-4 py-2.5 text-start text-sm font-extrabold transition-colors ${
                  active
                    ? 'border-saudi-green bg-saudi-green text-surface-pure'
                    : 'border-slate-300 bg-surface-muted text-slate-deep hover:border-saudi-green'
                }`}
              >
                <div>
                  {cor.originCity} → {cor.destinationCity}
                </div>
                <div className="text-xs opacity-80">
                  {cor.borderCrossing
                    ? `${cor.borderCrossing} • ${cor.distanceKm} km`
                    : `${cor.distanceKm} km`}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Custom City & Border Crossing Selection */}
      <section className="rounded-2xl border-2 border-slate-200 bg-surface-pure p-5">
        <div className="flex items-center gap-3 border-b border-slate-200 pb-3">
          <MapPinned className="h-6 w-6 text-saudi-green" />
          <h2 className="text-lg font-extrabold text-slate-deep">
            {t('wizard.step3_route_border')}
          </h2>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {t('ksa.origin_city')}
            </label>
            <select
              value={draft.originCity}
              onChange={(e) => onChange({ originCity: e.target.value })}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            >
              <option value="">{isRtl ? '-- اختر المدينة --' : '-- Select City --'}</option>
              {KSA_CITIES.map((city) => (
                <option key={city.code} value={city.nameEn}>
                  {getLocalizedLabel(city.nameAr, city.nameEn, locale)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {t('ksa.destination_city')}
            </label>
            <select
              value={draft.destinationCity}
              onChange={(e) => onChange({ destinationCity: e.target.value })}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            >
              <option value="">{isRtl ? '-- اختر المدينة --' : '-- Select City --'}</option>
              {KSA_CITIES.map((city) => (
                <option key={city.code} value={city.nameEn}>
                  {getLocalizedLabel(city.nameAr, city.nameEn, locale)}
                </option>
              ))}
              {KSA_BORDER_CROSSINGS.map((brd) => (
                <option key={brd.code} value={brd.nameEn}>
                  {getLocalizedLabel(brd.nameAr, brd.nameEn, locale)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4">
          <label className="block text-sm font-bold text-slate-deep">
            {t('ksa.hotel_name')}
          </label>
          <input
            type="text"
            value={draft.hotelName}
            onChange={(e) => onChange({ hotelName: e.target.value })}
            placeholder={
              isRtl
                ? 'مثال: فندق سويس أوتيل مكة / بولمان زمزم المدينة'
                : 'e.g. Swissotel Makkah / Pullman Zamzam Madinah'
            }
            className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
          />
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {t('ksa.border_crossing')} ({isRtl ? 'اختياري' : 'Optional'})
            </label>
            <select
              value={draft.checkpointName || draft.borderCrossing}
              onChange={(e) =>
                onChange({
                  borderCrossing: e.target.value,
                  checkpointName: e.target.value,
                })
              }
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            >
              <option value="">
                {isRtl ? 'بدون نقطة تفتيش محددة' : 'Direct Transfer (No Checkpoint)'}
              </option>
              {KSA_BORDER_CROSSINGS.map((brd) => (
                <option key={brd.code} value={brd.nameEn}>
                  {getLocalizedLabel(brd.nameAr, brd.nameEn, locale)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'رقم كشف النقل التسلسلي' : 'Kashaf Serial Number'}
            </label>
            <input
              type="text"
              readOnly
              value={draft.manifestNumber}
              dir="ltr"
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-200 bg-surface-muted px-4 text-base font-extrabold text-saudi-green-dark"
            />
          </div>
        </div>

        {error && (
          <p className="mt-3 flex items-center gap-1.5 text-sm font-bold text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </p>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3">
        <Button type="button" variant="outline" onClick={onBack}>
          {t('wizard.prevStep')}
        </Button>
        <Button type="button" variant="primary" onClick={handleValidateAndNext}>
          {t('wizard.nextStep')}
        </Button>
      </div>
    </div>
  );
}
