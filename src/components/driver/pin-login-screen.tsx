'use client';

import * as React from 'react';
import { AlertCircle, Clock, IdCard, Play, RefreshCw } from 'lucide-react';
import { useAuth } from '@/components/providers/auth-provider';
import { useLanguage } from '@/components/providers/language-provider';

export function PinLoginScreen() {
  const { iqamaLogin, checkPendingApproval } = useAuth();
  const { isRtl } = useLanguage();
  const [iqamaNumber, setIqamaNumber] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const [pendingRequestId, setPendingRequestId] = React.useState<string | null>(null);
  const [pendingDriverName, setPendingDriverName] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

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
            className="ft-press mt-6 flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-[#162657] px-6 text-base font-black text-white shadow-md hover:bg-[#263C83] hover:text-white disabled:opacity-60"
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

  return (
    <div className="ft-fade-up mx-auto max-w-md space-y-6 px-4 py-10">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-3xl border-2 border-[#162657] bg-white p-6 text-center shadow-sm"
      >
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#162657] text-white">
          <IdCard className="h-9 w-9" />
        </div>
        <h1 className="mt-4 text-2xl font-extrabold text-[#162657]">
          {isRtl ? 'ڈرائیور اقامہ لاگ ان' : 'Driver Iqama Sign In'}
        </h1>
        <p className="mt-1 text-sm font-semibold text-slate-600">
          {isRtl
            ? 'شروع کرنے کے لیے اپنا اقامہ نمبر درج کریں (پہلی بار ایڈمن منظوری ضروری ہے)'
            : 'Enter your Iqama number (first-time login requires Admin approval)'}
        </p>

        <div className="mt-6">
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={iqamaNumber}
            onChange={(e) => {
              setIqamaNumber(e.target.value.replace(/[^0-9]/g, ''));
              setError(null);
            }}
            placeholder={isRtl ? 'مثال: 2500000001' : 'e.g. 2500000001'}
            className="min-h-[64px] w-full rounded-2xl border-2 border-slate-300 bg-white px-4 text-center text-2xl font-extrabold tracking-widest text-[#162657] focus:border-[#F47C20] focus:outline-none"
          />
        </div>

        {error && (
          <p
            role="alert"
            className="mt-4 flex items-center justify-center gap-2 rounded-xl border-2 border-red-600 bg-red-50 p-3 text-sm font-bold text-red-700"
          >
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{error}</span>
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="ft-press mt-6 flex min-h-[68px] w-full items-center justify-center gap-3 rounded-2xl bg-[#F47C20] px-6 text-xl font-black text-white shadow-md hover:bg-[#D9650F] hover:text-white disabled:opacity-60"
        >
          <Play className="h-6 w-6 fill-current" />
          <span>
            {loading
              ? isRtl
                ? 'درخواست بھیجی جا رہی ہے...'
                : 'Submitting...'
              : isRtl
                ? 'شروع کریں / Start'
                : 'Start / شروع کریں'}
          </span>
        </button>
      </form>
    </div>
  );
}
