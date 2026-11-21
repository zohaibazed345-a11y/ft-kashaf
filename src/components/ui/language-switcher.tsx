'use client';

import * as React from 'react';
import { Globe } from 'lucide-react';
import { useLanguage } from '@/components/providers/language-provider';
import { cn } from '@/lib/utils';

export interface LanguageSwitcherProps {
  className?: string;
}

export function LanguageSwitcher({ className }: LanguageSwitcherProps) {
  const { locale, toggleLocale, t } = useLanguage();
  const isArabic = locale === 'ar-SA';

  return (
    <button
      type="button"
      onClick={toggleLocale}
      aria-label={t('nav.switchLanguage')}
      className={cn(
        'inline-flex min-h-[56px] min-w-[56px] items-center justify-center gap-2.5 rounded-xl border-2 border-slate-deep bg-surface-pure px-4 py-3 text-base font-extrabold text-slate-deep transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saudi-green focus-visible:ring-offset-2',
        className
      )}
    >
      <Globe className="h-5 w-5 shrink-0 text-saudi-green" aria-hidden="true" />
      <span className="flex items-center gap-1.5" dir="ltr">
        <span
          className={cn(
            'rounded px-1.5 py-0.5',
            isArabic
              ? 'bg-saudi-green text-surface-pure'
              : 'text-slate-500'
          )}
        >
          العربية
        </span>
        <span className="text-slate-400" aria-hidden="true">
          |
        </span>
        <span
          className={cn(
            'rounded px-1.5 py-0.5',
            !isArabic
              ? 'bg-saudi-green text-surface-pure'
              : 'text-slate-500'
          )}
        >
          EN
        </span>
      </span>
    </button>
  );
}
