'use client';

import * as React from 'react';
import { AlertCircle, MapPinned, Route, ShieldCheck } from 'lucide-react';
import { useLanguage } from '@/components/providers/language-provider';
import { Button } from '@/components/ui/button';
import {
  KSA_CHECKPOINTS,
  KSA_CITIES,
  KSA_STANDARD_CORRIDORS,
  generateKashafManifestNumber,
  resolveCheckpointsForRoute,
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

  const detectedCheckpoints = React.useMemo(
    () => resolveCheckpointsForRoute(draft.originCity, draft.destinationCity),
    [draft.originCity, draft.destinationCity]
  );

  const applyRouteUpdate = (nextOrigin: string, nextDest: string) => {
    const resolved = resolveCheckpointsForRoute(nextOrigin, nextDest);
    const primary = resolved[0]?.nameEn ?? '';
    onChange({
      originCity: nextOrigin,
      destinationCity: nextDest,
      borderCrossing: primary,
      checkpointName: primary,
    });
  };

  const handleSelectCorridor = (corridorId: string) => {
    const corridor = KSA_STANDARD_CORRIDORS.find((c) => c.id === corridorId);
    if (!corridor) return;
    setError(null);
    const resolved = resolveCheckpointsForRoute(
      corridor.originCity,
      corridor.destinationCity
    );
    const primary = corridor.borderCrossing ?? resolved[0]?.nameEn ?? '';
    onChange({
      originCity: corridor.originCity,
      destinationCity: corridor.destinationCity,
      borderCrossing: primary,
      checkpointName: primary,
    });
  };

  const handleValidateAndNext = () => {
    if (!draft.originCity.trim() || !draft.destinationCity.trim()) {
      setError(
        isRtl
          ? 'يرجى تحديد مدينة الانطلاق ومدينة الوصول.'
          : 'Please select or enter both origin and destination locations.'
      );
      return;
    }
    if (
      draft.originCity.trim().toLowerCase() ===
      draft.destinationCity.trim().toLowerCase()
    ) {
      setError(
        isRtl
          ? 'يجب أن تختلف مدينة الوصول عن مدينة الانطلاق.'
          : 'Destination must be different from origin.'
      );
      return;
    }
    setError(null);
    onNext();
  };

  const currentCheckpoint = draft.checkpointName || draft.borderCrossing || '';

  return (
    <div className="space-y-6">
      <datalist id="wizard-ksa-cities">
        {KSA_CITIES.map((city) => (
          <option key={city.code} value={city.nameEn}>
            {city.nameAr} ({city.region})
          </option>
        ))}
      </datalist>

      <datalist id="wizard-ksa-checkpoints">
        {KSA_CHECKPOINTS.map((cp) => (
          <option key={cp.code} value={cp.nameEn}>
            {cp.nameAr}
          </option>
        ))}
      </datalist>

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

      {/* Custom City & Auto-Detected Checkpoint Selection */}
      <section className="rounded-2xl border-2 border-slate-200 bg-surface-pure p-5">
        <div className="flex items-center gap-3 border-b border-slate-200 pb-3">
          <MapPinned className="h-6 w-6 text-saudi-green" />
          <h2 className="text-lg font-extrabold text-slate-deep">
            {t('wizard.step3_route_border')}
          </h2>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <label className="block text-sm font-bold text-slate-deep">
              {t('ksa.origin_city')}
            </label>
            <input
              type="text"
              list="wizard-ksa-cities"
              value={draft.originCity}
              onChange={(e) => applyRouteUpdate(e.target.value, draft.destinationCity)}
              placeholder={
                isRtl
                  ? 'اختر أو اكتب مدينة الانطلاق...'
                  : 'Select or type any KSA city / hub...'
              }
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>

          <div className="min-w-0">
            <label className="block text-sm font-bold text-slate-deep">
              {t('ksa.destination_city')}
            </label>
            <input
              type="text"
              list="wizard-ksa-cities"
              value={draft.destinationCity}
              onChange={(e) => applyRouteUpdate(draft.originCity, e.target.value)}
              placeholder={
                isRtl
                  ? 'اختر أو اكتب مدينة الوصول...'
                  : 'Select or type any KSA city / border...'
              }
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>
        </div>

        {/* Auto-Detected Route Checkpoints Pills */}
        {detectedCheckpoints.length > 0 && (
          <div className="mt-4 rounded-xl border border-saudi-green/30 bg-saudi-green-light/40 p-3.5">
            <p className="flex items-center gap-1.5 text-xs font-extrabold text-saudi-green-dark">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>
                {isRtl
                  ? `نقاط التفتيش والمواقيت على هذا المسار (${detectedCheckpoints.length})`
                  : `Auto-Detected Checkpoints Along Route (${detectedCheckpoints.length})`}
              </span>
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {detectedCheckpoints.map((cp) => {
                const selected = currentCheckpoint === cp.nameEn;
                return (
                  <button
                    key={cp.code}
                    type="button"
                    onClick={() =>
                      onChange({
                        borderCrossing: cp.nameEn,
                        checkpointName: cp.nameEn,
                      })
                    }
                    className={`min-h-[36px] rounded-full border px-3 py-1 text-xs font-extrabold transition-colors ${
                      selected
                        ? 'border-saudi-green bg-saudi-green text-white'
                        : 'border-slate-300 bg-white text-slate-deep hover:border-saudi-green'
                    }`}
                  >
                    {getLocalizedLabel(cp.nameAr, cp.nameEn, locale)}
                  </button>
                );
              })}
            </div>
          </div>
        )}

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
          <div className="min-w-0">
            <label className="block text-sm font-bold text-slate-deep">
              {t('ksa.border_crossing')} ({isRtl ? 'تلقائي / قابل للتعديل' : 'Auto / Editable'})
            </label>
            <input
              type="text"
              list="wizard-ksa-checkpoints"
              value={currentCheckpoint}
              onChange={(e) =>
                onChange({
                  borderCrossing: e.target.value,
                  checkpointName: e.target.value,
                })
              }
              placeholder={
                isRtl
                  ? 'نقطة تفتيش أو منفذ حدودي (اختياري)'
                  : 'Checkpoint / Miqat / Border (Optional)'
              }
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>

          <div className="min-w-0">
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
