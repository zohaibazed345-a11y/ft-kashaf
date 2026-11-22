'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Capacitor } from '@capacitor/core';
import {
  CheckCircle2,
  Cloud,
  Database,
  LogIn,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/components/providers/language-provider';
import { useAuth } from '@/components/providers/auth-provider';

export default function HomePage() {
  const router = useRouter();
  const { t, dir } = useLanguage();
  const { isAuthenticated } = useAuth();

  React.useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      router.replace('/driver');
    }
  }, [router]);

  const capabilities = [
    {
      label: t('status.cloudCore'),
      detail: 'Next.js App Router + Drizzle ORM + Vercel Postgres & Blob',
      icon: Cloud,
    },
    {
      label: t('status.nativeApk'),
      detail: 'Capacitor Android Wrapper (com.ftinternational.kashaf)',
      icon: Smartphone,
    },
    {
      label: t('status.offlineEngine'),
      detail: 'Dexie.js IndexedDB + Idempotent Two-Way Sync',
      icon: Database,
    },
    {
      label: t('status.compliance'),
      detail: `${t('brand.kashaf')} • ${t('brand.sajil')} • ${t('brand.bayan')} • ${t('brand.istimara')}`,
      icon: ShieldCheck,
    },
  ];

  return (
    <div dir={dir} className="min-h-screen bg-surface-pure text-slate-deep">
      <AppHeader portalMode="HOME" />

      <main className="mx-auto max-w-4xl px-6 py-10">
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-saudi-green bg-saudi-green-light p-5">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-7 w-7 shrink-0 text-saudi-green" />
            <div>
              <p className="text-lg font-extrabold text-saudi-green-dark">
                {t('status.systemReady')}
              </p>
              <p className="text-sm font-semibold text-slate-deep">
                {t('brand.tgaCheckpoint')}
              </p>
            </div>
          </div>

          {!isAuthenticated && (
            <Link href="/login">
              <Button variant="primary">
                <LogIn className="h-5 w-5" />
                <span>{t('nav.signIn')}</span>
              </Button>
            </Link>
          )}
        </section>

        <section className="mt-8 grid gap-4 sm:grid-cols-2">
          {capabilities.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.label}
                className="rounded-2xl border-2 border-slate-200 bg-surface-muted p-5"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-saudi-green text-surface-pure">
                    <Icon className="h-6 w-6" />
                  </div>
                  <h2 className="text-base font-bold text-slate-deep">
                    {item.label}
                  </h2>
                </div>
                <p className="mt-3 text-sm font-medium text-slate-600">
                  {item.detail}
                </p>
              </div>
            );
          })}
        </section>

        <section className="mt-8 flex flex-wrap gap-4">
          <Link href="/driver" className="min-w-[200px] flex-1">
            <Button variant="primary" className="w-full">
              {t('nav.driverWizard')}
            </Button>
          </Link>
          <Link href="/dashboard" className="min-w-[200px] flex-1">
            <Button variant="secondary" className="w-full">
              {t('nav.adminPortal')}
            </Button>
          </Link>
          <Link href="/login" className="min-w-[200px] flex-1">
            <Button variant="outline" className="w-full">
              {t('nav.signIn')}
            </Button>
          </Link>
        </section>
      </main>
    </div>
  );
}
