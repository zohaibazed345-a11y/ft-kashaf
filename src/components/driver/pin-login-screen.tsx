'use client';

import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  IdCard,
  MapPin,
  Play,
  RefreshCw,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { useAuth } from '@/components/providers/auth-provider';
import { useLanguage } from '@/components/providers/language-provider';

export function PinLoginScreen() {
  const { iqamaLogin, checkPendingApproval } = useAuth();
  const { isRtl } = useLanguage();
  const [iqamaNumber, setIqamaNumber] = React.useState('');
  const [locationOn, setLocationOn] = React.useState(false);
  const [locationChecking, setLocationChecking] = React.useState(false);
  const [locationError, setLocationError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const [pendingRequestId, setPendingRequestId] = React.useState<string | null>(null);
  const [pendingDriverName, setPendingDriverName] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const handleToggleLocation = async () => {
    if (locationOn) {
      setLocationOn(false);
      setLocationError(null);
      return;
    }

    setLocationChecking(true);
    setLocationError(null);

    try {
      if (Capacitor.isNativePlatform()) {
        const perm = await Geolocation.requestPermissions();
        if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
          setLocationOn(false);
          setLocationError(
            isRtl
              ? 'جاری رکھنے کے لیے لوکیشن کی اجازت دینا لازمی ہے۔'
              : 'Location permission is required to continue.'
          );
          return;
        }
        await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 8000 });
        setLocationOn(true);
      } else if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
        await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: false,
            timeout: 8000,
            maximumAge: 60000,
          });
        });
        setLocationOn(true);
      } else {
        setLocationOn(false);
        setLocationError(
          isRtl
            ? 'اس ڈیوائس پر لوکیشن دستیاب نہیں ہے۔'
            : 'Location services are not available on this device.'
        );
      }
    } catch {
      setLocationOn(false);
      setLocationError(
        isRtl
          ? 'لوکیشن کی اجازت مسترد کر دی گئی۔ براہ کرم سیٹنگز میں لوکیشن آن کریں۔'
          : 'Location permission denied. Please enable Location to continue.'
      );
    } finally {
      setLocationChecking(false);
    }
  };

  const handleCheckStatus = React.useCallback(async () => {
    if (!pendingRequestId) return;
    setChecking(true);
    const res = await checkPendingApproval(pendingRequestId);
    setChecking(false);
    if (!res.ok && !res.pending) {
      setPendingRequestId(null);
      setError(
        res.error ??
          (isRtl ? 'ایڈمن نے درخواست مسترد کر دی ہے' : 'Request was rejected by Admin')
      );
    }
  }, [pendingRequestId, checkPendingApproval, isRtl]);

  // Auto-poll every 5 seconds while waiting for Admin approval
  React.useEffect(() => {
    if (!pendingRequestId) return;
    const timer = window.setInterval(() => {
      void handleCheckStatus();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [pendingRequestId, handleCheckStatus]);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!locationOn) {
      setError(
        isRtl
          ? 'جاری رکھنے سے پہلے لوکیشن آن کرنا لازمی ہے'
          : 'Please turn ON Location before continuing'
      );
      return;
    }
    const value = iqamaNumber.trim();
    if (value.length < 6) {
      setError(
        isRtl
          ? 'براہ کرم درست اقامہ نمبر درج کریں'
          : 'Please enter your valid Iqama number'
      );
      return;
    }
    setLoading(true);
    setError(null);
    const result = await iqamaLogin(value);
    setLoading(false);
    if (result.pending && result.requestId) {
      setPendingRequestId(result.requestId);
      setPendingDriverName(result.driverName ?? value);
      return;
    }
    if (!result.ok) {
      setError(
        result.error ??
          (isRtl ? 'اقامہ نمبر فلیٹ میں درج نہیں ہے' : 'Iqama number not found in fleet')
      );
    }
  };

  if (pendingRequestId) {
    return (
      <div className="ft-fade-up mx-auto max-w-md space-y-6 px-4 py-10">
        <div className="rounded-3xl border-2 border-[#F47C20] bg-white p-6 text-center shadow-sm">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#FFF3E8] text-[#F47C20]">
            <Clock className="h-9 w-9 animate-pulse" />
          </div>
          <h1 className="mt-4 text-2xl font-extrabold text-[#162657]">
            {isRtl ? 'ایڈمن کی منظوری کا انتظار ہے' : 'Waiting for Admin Approval'}
          </h1>
          <p className="mt-2 text-sm font-semibold text-slate-600">
            {isRtl
              ? `آپ کی لاگ ان درخواست (${pendingDriverName}) ایڈمن پینل کو بھیج دی گئی ہے۔ منظوری ملنے پر آپ کا سیشن خودکار طور پر شروع ہو جائے گا۔`
              : `Your login request (${pendingDriverName}) has been sent to the Admin Panel. Your persistent session will start automatically once approved.`}
          </p>

          <button
            type="button"
            disabled={checking}
            onClick={() => void handleCheckStatus()}
            className="ft-press mt-6 flex min-h-[58px] w-full items-center justify-center gap-2 rounded-2xl bg-[#162657] px-6 text-base font-black text-white shadow-md hover:bg-[#263C83] hover:text-white disabled:opacity-60"
          >
            <RefreshCw className={`h-5 w-5 ${checking ? 'animate-spin' : ''}`} />
            <span>
              {checking
                ? isRtl
                  ? 'چیک کیا جا رہا ہے...'
                  : 'Checking...'
                : isRtl
                  ? 'منظوری چیک کریں'
                  : 'Check Approval Status'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setPendingRequestId(null);
              setError(null);
            }}
            className="mt-3 text-xs font-extrabold text-slate-500 underline hover:text-[#162657]"
          >
            {isRtl ? 'دوسرا اقامہ نمبر درج کریں' : 'Use a different Iqama number'}
          </button>
        </div>
      </div>
    );
  }

  const canContinue = locationOn && iqamaNumber.trim().length >= 6 && !loading;

  return (
    <div className="ft-fade-up mx-auto max-w-md space-y-6 px-4 py-8">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-3xl border-2 border-[#162657]/15 bg-white p-6 shadow-md"
      >
        <div className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#162657] text-white shadow-sm">
            <IdCard className="h-8 w-8" />
          </div>
          <h1 className="mt-3 text-2xl font-extrabold text-[#162657]">
            {isRtl ? 'ڈرائیور لاگ ان' : 'Driver Sign In'}
          </h1>
          <p className="mt-1 text-xs font-semibold text-slate-500">
            {isRtl
              ? 'اقامہ نمبر درج کریں اور لوکیشن آن کر کے جاری رکھیں'
              : 'Enter your Iqamah number and enable Location to continue'}
          </p>
        </div>

        {/* Iqamah Number Input */}
        <div className="mt-6">
          <label className="block text-xs font-extrabold uppercase tracking-wide text-[#162657]">
            {isRtl ? 'اقامہ نمبر' : 'Iqamah Number'}
          </label>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={iqamaNumber}
            onChange={(e) => {
              setIqamaNumber(e.target.value.replace(/[^0-9]/g, ''));
              setError(null);
            }}
            placeholder="2XXX XXXX XX"
            className="mt-1.5 min-h-[58px] w-full rounded-2xl border-2 border-slate-300 bg-white px-4 text-center text-xl font-extrabold tracking-widest text-[#162657] focus:border-[#F47C20] focus:outline-none"
          />
        </div>

        {/* Mandatory Location Permission Toggle Row */}
        <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border-2 border-slate-200 bg-[#F8FAFC] px-4 py-3.5">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                locationOn
                  ? 'bg-[#EEF2FF] text-[#162657]'
                  : 'bg-[#FFF3E8] text-[#F47C20]'
              }`}
            >
              {locationOn ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              ) : (
                <MapPin className="h-5 w-5" />
              )}
            </div>
            <div className="text-start">
              <p className="text-sm font-extrabold text-[#162657]">
                {isRtl ? 'لوکیشن (لازمی)' : 'Location (Required)'}
              </p>
              <p className="text-[11px] font-semibold text-slate-500">
                {locationChecking
                  ? isRtl
                    ? 'اجازت چیک کی جا رہی ہے...'
                    : 'Requesting permission...'
                  : locationOn
                    ? isRtl
                      ? 'لوکیشن فعال ہے ✓'
                      : 'Location enabled ✓'
                    : isRtl
                      ? 'جاری رکھنے کے لیے آن کریں'
                      : 'Turn ON to continue'}
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={locationOn}
            disabled={locationChecking}
            onClick={() => void handleToggleLocation()}
            className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#F47C20] focus:ring-offset-2 ${
              locationOn ? 'bg-[#F47C20]' : 'bg-slate-300'
            }`}
          >
            <span
              className={`inline-block h-6 w-6 transform rounded-full bg-white shadow transition-transform ${
                locationOn ? 'translate-x-7 rtl:-translate-x-7' : 'translate-x-1 rtl:-translate-x-1'
              }`}
            />
          </button>
        </div>

        {(locationError || error) && (
          <p
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-xl border-2 border-red-600 bg-red-50 p-3 text-xs font-bold text-red-700"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{locationError || error}</span>
          </p>
        )}

        <button
          type="submit"
          disabled={!canContinue}
          className="ft-press mt-6 flex min-h-[62px] w-full items-center justify-center gap-2.5 rounded-2xl bg-[#F47C20] px-6 text-lg font-black text-white shadow-md hover:bg-[#D9650F] hover:text-white disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 disabled:shadow-none"
        >
          <Play className="h-5 w-5 fill-current" />
          <span>
            {loading
              ? isRtl
                ? 'درخواست بھیجی جا رہی ہے...'
                : 'Submitting...'
              : isRtl
                ? 'جاری رکھیں / Continue'
                : 'Continue'}
          </span>
        </button>
      </form>
    </div>
  );
}
