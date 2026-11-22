'use client';

import * as React from 'react';
import { AlertCircle, IdCard, Play } from 'lucide-react';
import { useAuth } from '@/components/providers/auth-provider';
import { useLanguage } from '@/components/providers/language-provider';

export function PinLoginScreen() {
  const { iqamaLogin } = useAuth();
  const { isRtl } = useLanguage();
  const [iqamaNumber, setIqamaNumber] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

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
    if (!result.ok) {
      setError(
        result.error ??
          (isRtl ? 'اقامہ نمبر فلیٹ میں درج نہیں ہے' : 'Iqama number not found in fleet')
      );
    }
  };

  return (
    <div className="ft-fade-up mx-auto max-w-md space-y-6 px-4 py-10">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-3xl border-2 border-saudi-green bg-surface-pure p-6 text-center shadow-sm"
      >
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-saudi-green text-surface-pure">
          <IdCard className="h-9 w-9" />
        </div>
        <h1 className="mt-4 text-2xl font-extrabold text-slate-deep">
          {isRtl ? 'ڈرائیور اقامہ لاگ ان' : 'Driver Iqama Sign In'}
        </h1>
        <p className="mt-1 text-sm font-semibold text-slate-600">
          {isRtl
            ? 'شروع کرنے کے لیے ایک بار اپنا اقامہ نمبر درج کریں اور مستقل لاگ ان رہیں'
            : 'Enter your Iqama number once to sign in persistently'}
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
            className="min-h-[64px] w-full rounded-2xl border-2 border-slate-300 bg-surface-pure px-4 text-center text-2xl font-extrabold tracking-widest text-slate-deep focus:border-saudi-green focus:outline-none"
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
                ? 'لاگ ان ہو رہا ہے...'
                : 'Starting...'
              : isRtl
                ? 'شروع کریں / Start'
                : 'Start / شروع کریں'}
          </span>
        </button>
      </form>
    </div>
  );
}
