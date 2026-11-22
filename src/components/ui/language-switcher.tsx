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
  const isUrdu = locale === 'ur-PK';

  return (
    <button
      type="button"
      onClick={toggleLocale}
      aria-label={t('nav.switchLanguage')}
      className={cn(
        'inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-2 rounded-xl border-2 border-slate-deep bg-surface-pure px-3 py-2 text-sm font-extrabold text-slate-deep transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saudi-green focus-visible:ring-offset-2',
        className
      )}
    >
      <Globe className="h-4 w-4 shrink-0 text-saudi-green" aria-hidden="true" />
      <span className="flex items-center gap-1.5" dir="ltr">
        <span
          className={cn(
            'rounded px-1.5 py-0.5',
            isUrdu
              ? 'bg-saudi-green text-surface-pure'
              : 'text-slate-500'
          )}
        >
          اردو
        </span>
        <span className="text-slate-400" aria-hidden="true">
          |
        </span>
        <span
          className={cn(
            'rounded px-1.5 py-0.5',
            !isUrdu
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
