'use client';

import * as React from 'react';
import { Globe } from 'lucide-react';
import { useLanguage } from '@/components/providers/language-provider';
import type { SupportedLocale } from '@/locales/i18n';
import { cn } from '@/lib/utils';

export interface LanguageSwitcherProps {
  className?: string;
}

const LOCALE_OPTIONS: Array<{ code: SupportedLocale; label: string }> = [
  { code: 'ur-PK', label: 'اردو' },
  { code: 'en-US', label: 'EN' },
  { code: 'ar-SA', label: 'عربي' },
];

export function LanguageSwitcher({ className }: LanguageSwitcherProps) {
  const { locale, setLocale, t } = useLanguage();

  return (
    <div
      role="group"
      aria-label={t('nav.switchLanguage')}
      dir="ltr"
      className={cn(
        'inline-flex min-h-[44px] items-center gap-1 rounded-xl border-2 border-[#162657] bg-white p-1 text-xs font-extrabold text-[#162657] shadow-sm',
        className
      )}
    >
      <Globe className="mx-1 h-4 w-4 shrink-0 text-[#F47C20]" aria-hidden="true" />
      {LOCALE_OPTIONS.map((opt) => {
        const active = locale === opt.code;
        return (
          <button
            key={opt.code}
            type="button"
            onClick={() => setLocale(opt.code)}
            aria-pressed={active}
            className={cn(
              'min-h-[34px] rounded-lg px-2 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F47C20]',
              active
                ? 'bg-[#162657] text-white'
                : 'bg-white text-[#162657] hover:bg-[#EEF2FF] hover:text-[#162657]'
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
