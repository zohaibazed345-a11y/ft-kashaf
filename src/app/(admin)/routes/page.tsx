'use client';

import * as React from 'react';
import { ArrowRight, MapPin, Route, ShieldCheck } from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import { RoleGate } from '@/components/auth/role-gate';
import { useLanguage } from '@/components/providers/language-provider';
import {
  KSA_CHECKPOINTS,
  KSA_CITIES,
  KSA_STANDARD_CORRIDORS,
  resolveCheckpointsForRoute,
} from '@/lib/compliance/ksa-corridors';
import { getLocalizedLabel } from '@/lib/i18n/formatters';

const REGIONS = ['ALL', 'Makkah', 'Madinah', 'Central', 'Eastern', 'Northern', 'Southern'] as const;

export default function AdminRoutesPage() {
  const { dir, locale, isRtl, t } = useLanguage();
  const [testOrigin, setTestOrigin] = React.useState('Riyadh City & Hotels');
  const [testDest, setTestDest] = React.useState('Makkah Hotels');
  const [regionFilter, setRegionFilter] = React.useState<(typeof REGIONS)[number]>('ALL');

  const resolvedCheckpoints = React.useMemo(
    () => resolveCheckpointsForRoute(testOrigin, testDest),
    [testOrigin, testDest]
  );

  const filteredCities =
    regionFilter === 'ALL'
      ? KSA_CITIES
      : KSA_CITIES.filter((c) => c.region === regionFilter);

  const filteredCheckpoints =
    regionFilter === 'ALL'
      ? KSA_CHECKPOINTS
      : KSA_CHECKPOINTS.filter((c) => c.region === regionFilter);

  return (
    <div dir={dir} className="min-h-screen overflow-x-hidden bg-surface-pure text-slate-deep">
      <AppHeader portalMode="ADMIN" />

      <RoleGate allowedRoles={['ADMIN']}>
        <main className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:px-5 sm:py-8">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-deep">
              {t('admin.routes')}
            </h1>
            <p className="mt-1 text-sm font-semibold text-slate-600">
              {isRtl
                ? 'مرجع شامل لجميع المدن والمطارات السعودية ومسارات العمرة ونقاط التفتيش والمواقيت والمنافذ الحدودية'
                : 'Comprehensive KSA cities, airports, Umrah corridors, and dynamic MOI / TGA / Miqat / Border checkpoint resolver'}
            </p>
          </div>

          {/* Interactive Smart Checkpoint Resolver for Any Custom KSA Route */}
          <section className="rounded-2xl border-2 border-saudi-green bg-saudi-green-light/30 p-5">
            <div className="flex items-center gap-2 text-base font-extrabold text-saudi-green-dark">
              <ShieldCheck className="h-5 w-5 shrink-0" />
              <span>
                {isRtl
                  ? 'كاشف نقاط التفتيش التلقائي لأي مسار داخل المملكة'
                  : 'Smart KSA Route & Checkpoint Auto-Resolver'}
              </span>
            </div>
            <p className="mt-1 text-xs font-semibold text-slate-600">
              {isRtl
                ? 'اكتب أو اختر أي مدينة انطلاق ووصول (بالعربية أو الإنجليزية) لعرض نقاط التفتيش والمواقيت الحقيقية على الطريق.'
                : 'Enter or select any Saudi origin & destination (English or Arabic) to preview the exact ordered MOI, TGA, Miqat, and Border checkpoints.'}
            </p>

            <datalist id="routes-ksa-cities">
              {KSA_CITIES.map((city) => (
                <option key={city.code} value={city.nameEn}>
                  {city.nameAr}
                </option>
              ))}
            </datalist>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                list="routes-ksa-cities"
                value={testOrigin}
                onChange={(e) => setTestOrigin(e.target.value)}
                placeholder={isRtl ? 'مدينة الانطلاق (مثال: الرياض)' : 'Origin (e.g. Riyadh, Jeddah, Madinah)'}
                className="min-h-[48px] w-full rounded-xl border-2 border-slate-300 bg-white px-4 text-sm font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
              />
              <input
                type="text"
                list="routes-ksa-cities"
                value={testDest}
                onChange={(e) => setTestDest(e.target.value)}
                placeholder={isRtl ? 'مدينة الوصول (مثال: مكة)' : 'Destination (e.g. Makkah, Yanbu, Dammam)'}
                className="min-h-[48px] w-full rounded-xl border-2 border-slate-300 bg-white px-4 text-sm font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {resolvedCheckpoints.length === 0 ? (
                <span className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-500">
                  {isRtl
                    ? 'نقل محلي مباشر (لا توجد نقطة تفتيش طريق سريع)'
                    : 'Direct local transfer (no highway checkpoint required)'}
                </span>
              ) : (
                resolvedCheckpoints.map((cp, idx) => (
                  <React.Fragment key={cp.code}>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-saudi-green bg-white px-3 py-1.5 text-xs font-extrabold text-saudi-green-dark shadow-xs">
                      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-saudi-green text-[10px] text-white">
                        {idx + 1}
                      </span>
                      <span>{getLocalizedLabel(cp.nameAr, cp.nameEn, locale)}</span>
                    </span>
                    {idx < resolvedCheckpoints.length - 1 && (
                      <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                    )}
                  </React.Fragment>
                ))
              )}
            </div>
          </section>

          {/* Standard Corridors */}
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-deep">
              <Route className="h-5 w-5 text-saudi-green" />
              <span>
                {isRtl ? 'مسارات العمرة المعتمدة' : 'Standard Umrah Corridors'} (
                {KSA_STANDARD_CORRIDORS.length})
              </span>
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {KSA_STANDARD_CORRIDORS.map((c) => {
                const cps = resolveCheckpointsForRoute(c.originCity, c.destinationCity);
                return (
                  <div
                    key={c.id}
                    className="rounded-2xl border-2 border-slate-200 bg-surface-muted p-4"
                  >
                    <p className="break-words text-base font-extrabold text-slate-deep">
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
                    {cps.length > 1 && (
                      <p className="mt-1 text-[11px] font-semibold text-slate-500">
                        {cps.map((cp) => (isRtl ? cp.nameAr : cp.nameEn)).join(' → ')}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Region Filter Tabs */}
          <div className="flex flex-wrap gap-2">
            {REGIONS.map((reg) => (
              <button
                key={reg}
                type="button"
                onClick={() => setRegionFilter(reg)}
                className={`min-h-[40px] rounded-xl border-2 px-3.5 text-xs font-extrabold transition-colors ${
                  regionFilter === reg
                    ? 'border-saudi-green bg-saudi-green text-white'
                    : 'border-slate-300 bg-surface-muted text-slate-deep hover:border-saudi-green'
                }`}
              >
                {reg === 'ALL' ? (isRtl ? 'كل المناطق' : 'All Regions') : reg}
              </button>
            ))}
          </div>

          {/* KSA MOI, TGA, Miqat & Border Checkpoints */}
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-deep">
              <ShieldCheck className="h-5 w-5 text-saudi-green" />
              <span>
                {isRtl
                  ? 'نقاط التفتيش والمواقيت والمنافذ الحدودية'
                  : 'KSA MOI, TGA, Miqat & Border Checkpoints'}{' '}
                ({filteredCheckpoints.length})
              </span>
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {filteredCheckpoints.map((b) => (
                <div
                  key={b.code}
                  className="min-w-0 rounded-2xl border-2 border-slate-200 bg-surface-pure p-4"
                >
                  <p className="break-words text-sm font-extrabold text-slate-deep">
                    {getLocalizedLabel(b.nameAr, b.nameEn, locale)}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-slate-600">
                    {b.region} • {b.neighborCountry}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Major KSA Cities & Hubs */}
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-deep">
              <MapPin className="h-5 w-5 text-saudi-green" />
              <span>
                {isRtl
                  ? 'المدن والمطارات والمحطات السعودية'
                  : 'KSA Cities, Airports & Transport Hubs'}{' '}
                ({filteredCities.length})
              </span>
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {filteredCities.map((city) => (
                <div
                  key={city.code}
                  className="min-w-0 rounded-xl border border-slate-200 bg-surface-muted px-4 py-3"
                >
                  <p className="break-words text-sm font-extrabold text-slate-deep">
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
