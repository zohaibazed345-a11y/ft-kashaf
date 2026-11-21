'use client';

import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface KpiCardProps {
  label: string;
  value: number | string;
  icon: LucideIcon;
  badgeText?: string;
  badgeTone?: 'green' | 'amber' | 'slate';
  href?: string;
  actionLabel?: string;
}

export function KpiCard({
  label,
  value,
  icon: Icon,
  badgeText,
  badgeTone = 'slate',
  href,
  actionLabel,
}: KpiCardProps) {
  const badgeClasses = {
    green: 'bg-saudi-green-light text-saudi-green-dark',
    amber: 'bg-offline-amber-light text-offline-amber',
    slate: 'bg-slate-200 text-slate-deep',
  }[badgeTone];

  return (
    <div className="flex flex-col justify-between rounded-2xl border-2 border-slate-200 bg-surface-pure p-5">
      <div>
        <div className="flex items-center justify-between gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-saudi-green text-surface-pure">
            <Icon className="h-6 w-6" />
          </div>
          {badgeText && (
            <span
              className={cn(
                'rounded-full px-3 py-1 text-xs font-extrabold',
                badgeClasses
              )}
            >
              {badgeText}
            </span>
          )}
        </div>

        <p className="mt-4 text-sm font-bold text-slate-600">{label}</p>
        <p className="mt-1 text-3xl font-extrabold text-slate-deep">{value}</p>
      </div>

      {href && actionLabel && (
        <Link
          href={href}
          className="mt-4 inline-flex min-h-[48px] items-center justify-center rounded-xl border-2 border-slate-200 bg-surface-muted px-4 py-2 text-sm font-extrabold text-slate-deep hover:border-saudi-green hover:text-saudi-green"
        >
          {actionLabel}
        </Link>
      )}
    </div>
  );
}
