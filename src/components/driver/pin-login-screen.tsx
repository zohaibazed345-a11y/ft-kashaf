'use client';

import * as React from 'react';
import { AlertCircle, KeyRound, Play } from 'lucide-react';
import { useAuth } from '@/components/providers/auth-provider';
import { useLanguage } from '@/components/providers/language-provider';

const QUICK_PINS = ['1', '2', '3', '4', '5'] as const;

export function PinLoginScreen() {
  const { pinLogin } = useAuth();
  const { isRtl } = useLanguage();
  const [pin, setPin] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (targetPin?: string) => {
    const value = (targetPin ?? pin).trim();
    if (!value) {
      setError(isRtl ? 'يرجى اختيار أو إدخال رقم السائق (PIN)' : 'Please tap or enter your Driver PIN');
      return;
    }
    setLoading(true);
    setError(null);
    const result = await pinLogin(value);
    setLoading(false);
    if (!result.ok) {
      setError(result.error ?? (isRtl ? 'رقم PIN غير صحيح' : 'Invalid Driver PIN'));
    }
  };

  return (
    <div className="mx-auto max-w-md space-y-6 px-4 py-8">
      <div className="rounded-3xl border-2 border-saudi-green bg-surface-pure p-6 text-center shadow-sm">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-saudi-green text-surface-pure">
          <KeyRound className="h-9 w-9" />
        </div>
        <h1 className="mt-4 text-2xl font-extrabold text-slate-deep">
          {isRtl ? 'دخول السائق السريع' : 'Driver Quick PIN Login'}
        </h1>
        <p className="mt-1 text-base font-semibold text-slate-600">
          {isRtl
            ? 'اضغط رقمك (١–٥) ثم ابدأ'
            : 'Tap your PIN (1–5) and press Start'}
        </p>

        {/* Oversized 1-5 Quick PIN Buttons */}
        <div className="mt-6 grid grid-cols-5 gap-2.5">
          {QUICK_PINS.map((num) => {
            const active = pin === num;
            return (
              <button
                key={num}
                type="button"
                disabled={loading}
                onClick={() => {
                  setPin(num);
                  setError(null);
                }}
                className={`min-h-[68px] rounded-2xl border-2 text-2xl font-black transition-all ${
                  active
                    ? 'scale-105 border-saudi-green bg-saudi-green text-surface-pure shadow-md'
                    : 'border-slate-300 bg-surface-muted text-slate-deep hover:border-saudi-green'
                }`}
              >
                {num}
              </button>
            );
          })}
        </div>

        {/* Custom PIN Input */}
        <div className="mt-4">
          <input
            type="text"
            inputMode="numeric"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value);
              setError(null);
            }}
            placeholder={isRtl ? 'أو أدخل رقم PIN مخصص' : 'Or enter custom PIN'}
            className="min-h-[58px] w-full rounded-2xl border-2 border-slate-300 bg-surface-pure px-4 text-center text-xl font-extrabold tracking-widest text-slate-deep focus:border-saudi-green focus:outline-none"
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

        {/* Huge Start Button */}
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleSubmit()}
          className="mt-6 flex min-h-[68px] w-full items-center justify-center gap-3 rounded-2xl bg-saudi-green px-6 text-xl font-black text-surface-pure shadow-md transition-opacity hover:opacity-95 disabled:opacity-60"
        >
          <Play className="h-6 w-6 fill-current" />
          <span>
            {loading
              ? isRtl
                ? 'جاري الدخول...'
                : 'Starting...'
              : isRtl
                ? 'ابدأ / Start'
                : 'Start / ابدأ'}
          </span>
        </button>
      </div>
    </div>
  );
}
