'use client';

import * as React from 'react';
import { AlertCircle, Save, X } from 'lucide-react';
import type { Driver, IdentityType } from '@/db/schema';
import { useLanguage } from '@/components/providers/language-provider';
import { Button } from '@/components/ui/button';
import {
  detectIdentityTypeFromNumber,
  validateSaudiIdentity,
} from '@/lib/compliance/ksa-validators';

export interface DriverFormPayload {
  id?: string;
  fullNameAr: string;
  fullNameEn: string;
  identityType: IdentityType;
  identityNumber: string;
  nationality: string;
  mobileNumber: string;
  licenseNumber: string;
  licenseExpiryDate: string;
  iqamaExpiryDate: string | null;
  loginEmail?: string;
  loginPassword?: string;
}

export interface DriverFormCardProps {
  initialDriver?: Driver | null;
  submitting: boolean;
  onSubmit: (payload: DriverFormPayload) => Promise<void>;
  onCancel: () => void;
}

export function DriverFormCard({
  initialDriver,
  submitting,
  onSubmit,
  onCancel,
}: DriverFormCardProps) {
  const { isRtl, t } = useLanguage();

  const [fullNameAr, setFullNameAr] = React.useState(
    initialDriver?.fullNameAr ?? ''
  );
  const [fullNameEn, setFullNameEn] = React.useState(
    initialDriver?.fullNameEn ?? ''
  );
  const [identityType, setIdentityType] = React.useState<IdentityType>(
    (initialDriver?.identityType as IdentityType) ?? 'IQAMA'
  );
  const [identityNumber, setIdentityNumber] = React.useState(
    initialDriver?.identityNumber ?? ''
  );
  const [nationality, setNationality] = React.useState(
    initialDriver?.nationality ?? ''
  );
  const [mobileNumber, setMobileNumber] = React.useState(
    initialDriver?.mobileNumber ?? ''
  );
  const [licenseNumber, setLicenseNumber] = React.useState(
    initialDriver?.licenseNumber ?? ''
  );
  const [licenseExpiryDate, setLicenseExpiryDate] = React.useState(
    initialDriver?.licenseExpiryDate ?? ''
  );
  const [iqamaExpiryDate, setIqamaExpiryDate] = React.useState(
    initialDriver?.iqamaExpiryDate ?? ''
  );
  const [provisionLogin, setProvisionLogin] = React.useState(false);
  const [loginEmail, setLoginEmail] = React.useState('');
  const [loginPassword, setLoginPassword] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  const handleIdentityChange = (val: string) => {
    setIdentityNumber(val);
    const detected = detectIdentityTypeFromNumber(val);
    if (detected) setIdentityType(detected);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const idCheck = validateSaudiIdentity(
      identityType,
      identityNumber,
      nationality
    );
    if (!idCheck.valid) {
      setError(t(idCheck.errorKey ?? 'validation.required'));
      return;
    }

    if (provisionLogin && !initialDriver) {
      if (!loginEmail.trim() || loginPassword.length < 8) {
        setError(
          isRtl
            ? 'يرجى إدخال بريد إلكتروني صحيح وكلمة مرور من ٨ خانات على الأقل.'
            : 'Provide a valid login email and a password of at least 8 characters.'
        );
        return;
      }
    }

    await onSubmit({
      ...(initialDriver?.id ? { id: initialDriver.id } : {}),
      fullNameAr: fullNameAr.trim(),
      fullNameEn: fullNameEn.trim(),
      identityType,
      identityNumber: idCheck.normalized,
      nationality: nationality.trim(),
      mobileNumber: mobileNumber.trim(),
      licenseNumber: licenseNumber.trim(),
      licenseExpiryDate,
      iqamaExpiryDate: iqamaExpiryDate || null,
      ...(provisionLogin && !initialDriver
        ? { loginEmail: loginEmail.trim(), loginPassword }
        : {}),
    });
  };

  return (
    <section className="rounded-2xl border-2 border-saudi-green bg-surface-pure p-5">
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <h2 className="text-lg font-extrabold text-slate-deep">
          {initialDriver
            ? isRtl
              ? 'تعديل بيانات السائق'
              : 'Edit Driver Profile'
            : isRtl
              ? 'تسجيل سائق جديد'
              : 'Register New Driver'}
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

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'الاسم الكامل (عربي)' : 'Full Name (Arabic)'}
            </label>
            <input
              type="text"
              required
              value={fullNameAr}
              onChange={(e) => setFullNameAr(e.target.value)}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'الاسم الكامل (إنجليزي)' : 'Full Name (English)'}
            </label>
            <input
              type="text"
              required
              value={fullNameEn}
              onChange={(e) => setFullNameEn(e.target.value)}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'نوع الهوية' : 'Identity Type'}
            </label>
            <select
              value={identityType}
              onChange={(e) => setIdentityType(e.target.value as IdentityType)}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-sm font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            >
              <option value="IQAMA">{t('ksa.iqama')}</option>
              <option value="NATIONAL_ID">{t('ksa.national_id')}</option>
              <option value="BORDER_NUMBER">{t('ksa.border_number')}</option>
              <option value="PASSPORT">{t('ksa.passport')}</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'رقم الهوية / الإقامة' : 'Identity Number'}
            </label>
            <input
              type="text"
              required
              value={identityNumber}
              onChange={(e) => handleIdentityChange(e.target.value)}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'الجنسية' : 'Nationality'}
            </label>
            <input
              type="text"
              required
              value={nationality}
              onChange={(e) => setNationality(e.target.value)}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'رقم الجوال' : 'Mobile Number'}
            </label>
            <input
              type="tel"
              required
              placeholder="+9665XXXXXXXX"
              value={mobileNumber}
              onChange={(e) => setMobileNumber(e.target.value)}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'رقم رخصة القيادة' : 'Driving License Number'}
            </label>
            <input
              type="text"
              required
              value={licenseNumber}
              onChange={(e) => setLicenseNumber(e.target.value)}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'تاريخ انتهاء الرخصة' : 'License Expiry Date'}
            </label>
            <input
              type="date"
              required
              value={licenseExpiryDate}
              onChange={(e) => setLicenseExpiryDate(e.target.value)}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-deep">
              {isRtl ? 'تاريخ انتهاء الإقامة (اختياري)' : 'Iqama Expiry Date (Optional)'}
            </label>
            <input
              type="date"
              value={iqamaExpiryDate}
              onChange={(e) => setIqamaExpiryDate(e.target.value)}
              className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            />
          </div>
        </div>

        {!initialDriver && (
          <div className="rounded-xl border-2 border-slate-200 bg-surface-muted p-4">
            <label className="flex cursor-pointer items-center gap-3 text-sm font-extrabold text-slate-deep">
              <input
                type="checkbox"
                checked={provisionLogin}
                onChange={(e) => setProvisionLogin(e.target.checked)}
                className="h-5 w-5 accent-saudi-green"
              />
              <span>
                {isRtl
                  ? 'إنشاء حساب دخول لتطبيق السائق (APK)'
                  : 'Provision Driver App Login Account (APK)'}
              </span>
            </label>

            {provisionLogin && (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder={isRtl ? 'البريد الإلكتروني للسائق' : 'Driver login email'}
                  className="min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder={isRtl ? 'كلمة المرور (٨ خانات+)' : 'Password (8+ chars)'}
                  className="min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
                />
              </div>
            )}
          </div>
        )}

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
                  ? 'حفظ السائق'
                  : 'Save Driver'}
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
