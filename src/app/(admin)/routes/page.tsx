'use client';

import { MapPin, Route, ShieldCheck } from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import { RoleGate } from '@/components/auth/role-gate';
import { useLanguage } from '@/components/providers/language-provider';
import {
  KSA_BORDER_CROSSINGS,
  KSA_CITIES,
  KSA_STANDARD_CORRIDORS,
} from '@/lib/compliance/ksa-corridors';
import { getLocalizedLabel } from '@/lib/i18n/formatters';

export default function AdminRoutesPage() {
  const { dir, locale, isRtl, t } = useLanguage();

  return (
    <div dir={dir} className="min-h-screen bg-surface-pure text-slate-deep">
      <AppHeader portalMode="ADMIN" />

      <RoleGate allowedRoles={['ADMIN']}>
        <main className="mx-auto max-w-6xl space-y-8 px-5 py-8">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-deep">
              {t('admin.routes')}
            </h1>
            <p className="mt-1 text-sm font-semibold text-slate-600">
              {isRtl
                ? 'مرجع مسارات نقل المعتمرين المعتمدة والفنادق والمطارات ونقاط التفتيش والمواقيت'
                : 'Approved Umrah transport corridors, Makkah & Madinah hubs, airports, and TGA/Miqat checkpoints'}
            </p>
          </div>

          {/* Standard Corridors */}
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-deep">
              <Route className="h-5 w-5 text-saudi-green" />
              <span>
                {isRtl ? 'مسارات العمرة المعتمدة' : 'Standard Umrah Corridors'}
              </span>
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {KSA_STANDARD_CORRIDORS.map((c) => (
                <div
                  key={c.id}
                  className="rounded-2xl border-2 border-slate-200 bg-surface-muted p-4"
                >
                  <p className="text-base font-extrabold text-slate-deep">
                    {c.originCity} → {c.destinationCity}
                  </p>
                  <p className="mt-1 text-xs font-bold text-saudi-green-dark">
                    {c.borderCrossing
                      ? `${t('ksa.border_crossing')}: ${c.borderCrossing}`
                      : isRtl
                        ? 'نقل مباشر'
                        : 'Direct Transfer'}{' '}
                    • {c.distanceKm} km
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Umrah Checkpoints & Miqats */}
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-deep">
              <ShieldCheck className="h-5 w-5 text-saudi-green" />
              <span>
                {isRtl ? 'نقاط التفتيش والمواقيت' : 'Umrah Checkpoints & Miqats'}
              </span>
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {KSA_BORDER_CROSSINGS.map((b) => (
                <div
                  key={b.code}
                  className="rounded-2xl border-2 border-slate-200 bg-surface-pure p-4"
                >
                  <p className="text-sm font-extrabold text-slate-deep">
                    {getLocalizedLabel(b.nameAr, b.nameEn, locale)}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-slate-600">
                    {b.region} • {b.neighborCountry}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Major KSA Cities */}
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-deep">
              <MapPin className="h-5 w-5 text-saudi-green" />
              <span>
                {isRtl ? 'محطات ومطارات العمرة الرئيسية' : 'Major Umrah Hubs & Airports'}
              </span>
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {KSA_CITIES.map((city) => (
                <div
                  key={city.code}
                  className="rounded-xl border border-slate-200 bg-surface-muted px-4 py-3"
                >
                  <p className="text-sm font-extrabold text-slate-deep">
                    {getLocalizedLabel(city.nameAr, city.nameEn, locale)}
                  </p>
                  <p className="text-xs font-semibold text-slate-500">
                    {city.code} • {city.region}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </main>
      </RoleGate>
    </div>
  );
}
