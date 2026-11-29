'use client';

import * as React from 'react';
import { AlertCircle, Save, X } from 'lucide-react';
import { useLanguage } from '@/components/providers/language-provider';
import { Button } from '@/components/ui/button';
import {
  formatDualSaudiPlate,
  validateChassisVin,
  validateSaudiPlate,
  validateSaudiSequenceNumber,
} from '@/lib/compliance/ksa-plates';
import type { Vehicle } from '@/db/schema';

const PLATE_TYPES = [
  'PUBLIC_TRANSPORT',
  'PASSENGER_BUS',
  'GENERAL_TRANSPORT',
  'HEAVY_FREIGHT',
  'TRAILER',
  'REFRIGERATED',
] as const;

export interface VehicleFormPayload {
  id?: string;
  plateNumberAr: string;
  plateNumberEn: string;
  plateType: string;
  vehicleModel?: string | null;
  modelYear?: number | null;
  vehicleColor?: string | null;
  operatingCardNumber?: string | null;
  operatingCardIssueDate?: string | null;
  operatingCardExpiryDate?: string | null;
  chassisNumber: string;
  sequenceNumber: string;
  status: 'ACTIVE' | 'MAINTENANCE' | 'INACTIVE';
}

export interface VehicleFormCardProps {
  initialVehicle?: Vehicle | null;
  submitting: boolean;
  onSubmit: (payload: VehicleFormPayload) => Promise<void>;
  onCancel: () => void;
}

export function VehicleFormCard({
  initialVehicle,
  submitting,
  onSubmit,
  onCancel,
}: VehicleFormCardProps) {
  const { isRtl, t } = useLanguage();

  const initialParts = React.useMemo(() => {
    const en = initialVehicle?.plateNumberEn ?? '';
    const letters = en.match(/[A-Z]{1,3}/i)?.[0]?.toUpperCase() ?? '';
    const digits = en.match(/\d{1,4}/)?.[0] ?? '';
    return { letters, digits };
  }, [initialVehicle]);

  const [lettersEn, setLettersEn] = React.useState(initialParts.letters);
  const [digits, setDigits] = React.useState(initialParts.digits);
  const [plateType, setPlateType] = React.useState(
    initialVehicle?.plateType ?? 'PUBLIC_TRANSPORT'
  );
  const [vehicleModel, setVehicleModel] = React.useState(
    initialVehicle?.vehicleModel ?? 'Hyundai STARIA 2022'
  );
  const [modelYear, setModelYear] = React.useState(
    initialVehicle?.modelYear ? String(initialVehicle.modelYear) : '2022'
  );
  const [vehicleColor, setVehicleColor] = React.useState(
    initialVehicle?.vehicleColor ?? ''
  );
  const [operatingCardNumber, setOperatingCardNumber] = React.useState(
    initialVehicle?.operatingCardNumber ?? ''
  );
  const [operatingCardIssueDate, setOperatingCardIssueDate] = React.useState(
    initialVehicle?.operatingCardIssueDate
      ? String(initialVehicle.operatingCardIssueDate).slice(0, 10)
      : ''
  );
  const [operatingCardExpiryDate, setOperatingCardExpiryDate] = React.useState(
    initialVehicle?.operatingCardExpiryDate
      ? String(initialVehicle.operatingCardExpiryDate).slice(0, 10)
      : ''
  );
  const [chassisNumber, setChassisNumber] = React.useState(
    initialVehicle?.chassisNumber ?? ''
  );
  const [sequenceNumber, setSequenceNumber] = React.useState(
    initialVehicle?.sequenceNumber ?? ''
  );
  const [status, setStatus] = React.useState<'ACTIVE' | 'MAINTENANCE' | 'INACTIVE'>(
    (initialVehicle?.status as 'ACTIVE' | 'MAINTENANCE' | 'INACTIVE') ?? 'ACTIVE'
  );
  const [error, setError] = React.useState<string | null>(null);

  const formattedPlate = React.useMemo(
    () => formatDualSaudiPlate(digits, lettersEn),
    [digits, lettersEn]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const plateCheck = validateSaudiPlate(
      formattedPlate.plateEn,
      formattedPlate.plateAr
    );
    if (!plateCheck.valid) {
      setError(t(plateCheck.errorKey ?? 'validation.invalidPlate'));
      return;
    }
    if (!validateChassisVin(chassisNumber)) {
      setError(t('validation.invalidVin'));
      return;
    }
    if (!validateSaudiSequenceNumber(sequenceNumber)) {
      setError(t('validation.invalidSequenceNumber'));
      return;
    }

    const parsedYear = modelYear.trim() ? Number(modelYear.trim()) : null;

    await onSubmit({
      ...(initialVehicle?.id ? { id: initialVehicle.id } : {}),
      plateNumberEn: formattedPlate.plateEn,
      plateNumberAr: formattedPlate.plateAr,
      plateType,
      vehicleModel: vehicleModel.trim() || null,
      modelYear: Number.isFinite(parsedYear) ? parsedYear : null,
      vehicleColor: vehicleColor.trim() || null,
      operatingCardNumber: operatingCardNumber.trim() || null,
      operatingCardIssueDate: operatingCardIssueDate.trim() || null,
      operatingCardExpiryDate: operatingCardExpiryDate.trim() || null,
      chassisNumber: chassisNumber.trim().toUpperCase(),
      sequenceNumber: sequenceNumber.trim(),
      status,
    });
  };

  return (
    <section className="rounded-2xl border-2 border-saudi-green bg-surface-pure p-5">
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <h2 className="text-lg font-extrabold text-slate-deep">
          {initialVehicle
            ? isRtl
              ? 'تعديل بيانات المركبة'
              : 'Edit Vehicle'
            : isRtl
              ? 'إضافة مركبة جديدة للأسطول'
              : 'Register New Fleet Vehicle'}
        </h2>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Close"
          className="rounded-lg p-2 text-slate-500 hover:bg-surface-muted"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Live Saudi License Plate Preview */}
      <div className="mt-4 flex items-center justify-between rounded-xl border-2 border-slate-deep bg-surface-muted px-5 py-3">
        <div className="text-xs font-extrabold tracking-widest text-saudi-green">
          KSA • السعودية
        </div>
        <div className="flex items-center gap-6">
          <span className="text-xl font-extrabold tracking-widest text-slate-deep" dir="ltr">
            {formattedPlate.plateEn || 'ABC 1234'}
          </span>
          <span className="text-xl font-extrabold text-saudi-green-dark" dir="rtl">
            {formattedPlate.plateAr || 'أ ب ج ١٢٣٤'}
          </span>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'أحرف اللوحة (3 أحرف إنجليزية)' : 'Plate Letters (3 EN Letters)'}
            </label>
            <input
              type="text"
              maxLength={3}
              required
              value={lettersEn}
              onChange={(e) => setLettersEn(e.target.value.toUpperCase())}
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
              required
              value={digits}
              onChange={(e) => setDigits(e.target.value)}
              placeholder="1234"
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-extrabold tracking-widest text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'طراز المركبة' : 'Vehicle Model'}
            </label>
            <input
              type="text"
              value={vehicleModel}
              onChange={(e) => setVehicleModel(e.target.value)}
              placeholder="Hyundai STARIA 2022"
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'سنة الصنع' : 'Model Year'}
            </label>
            <input
              type="number"
              min={1990}
              max={2040}
              value={modelYear}
              onChange={(e) => setModelYear(e.target.value)}
              placeholder="2022"
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'اللون' : 'Color'}
            </label>
            <input
              type="text"
              value={vehicleColor}
              onChange={(e) => setVehicleColor(e.target.value)}
              placeholder="اسود (Black)"
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'رقم بطاقة التشغيل (TGA)' : 'TGA Operation Card No.'}
            </label>
            <input
              type="text"
              value={operatingCardNumber}
              onChange={(e) => setOperatingCardNumber(e.target.value)}
              placeholder="35-00065886"
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'تاريخ إصدار البطاقة' : 'Card Issue Date'}
            </label>
            <input
              type="date"
              value={operatingCardIssueDate}
              onChange={(e) => setOperatingCardIssueDate(e.target.value)}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'تاريخ انتهاء البطاقة' : 'Card Expiry Date'}
            </label>
            <input
              type="date"
              value={operatingCardExpiryDate}
              onChange={(e) => setOperatingCardExpiryDate(e.target.value)}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {t('ksa.chassis_number')}
            </label>
            <input
              type="text"
              maxLength={17}
              required
              value={chassisNumber}
              onChange={(e) => setChassisNumber(e.target.value.toUpperCase())}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold uppercase tracking-wider text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {t('ksa.sequence_number')}
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={12}
              required
              value={sequenceNumber}
              onChange={(e) => setSequenceNumber(e.target.value)}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'نوع المركبة / اللوحة' : 'Vehicle / Plate Type'}
            </label>
            <select
              value={plateType}
              onChange={(e) => setPlateType(e.target.value)}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            >
              {PLATE_TYPES.map((pt) => (
                <option key={pt} value={pt}>
                  {pt.replace('_', ' ')}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'حالة المركبة' : 'Status'}
            </label>
            <select
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as 'ACTIVE' | 'MAINTENANCE' | 'INACTIVE')
              }
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="MAINTENANCE">MAINTENANCE</option>
              <option value="INACTIVE">INACTIVE</option>
            </select>
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="flex items-center gap-2 rounded-xl border-2 border-red-600 bg-red-50 px-4 py-3 text-sm font-bold text-red-700"
          >
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{error}</span>
          </p>
        )}

        <div className="flex flex-wrap gap-3">
          <Button type="submit" variant="primary" disabled={submitting}>
            <Save className="h-5 w-5" />
            <span>
              {submitting
                ? isRtl
                  ? 'جاري الحفظ...'
                  : 'Saving...'
                : isRtl
                  ? 'حفظ المركبة'
                  : 'Save Vehicle'}
            </span>
          </Button>
          <Button type="button" variant="outline" onClick={onCancel}>
            {isRtl ? 'إلغاء' : 'Cancel'}
          </Button>
        </div>
      </form>
    </section>
  );
}
