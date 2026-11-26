'use client';

import * as React from 'react';
import Link from 'next/link';
import { AlertTriangle, Edit3, FileText, Plus, Search, Trash2, Users } from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import { RoleGate } from '@/components/auth/role-gate';
import {
  DriverFormCard,
  type DriverFormPayload,
} from '@/components/admin/driver-form-card';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/components/providers/language-provider';
import { loadOfflineAuthSession } from '@/lib/offline/auth-session';
import { getLocalizedLabel } from '@/lib/i18n/formatters';
import type { Driver } from '@/db/schema';

interface EnrichedDriver extends Driver {
  loginEmail: string | null;
  loginActive: boolean;
  daysUntilEarliestExpiry: number | null;
  isExpired: boolean;
  expiringWithin30Days: boolean;
}

type WatchdogFilter = 'ALL' | 'EXPIRING_30_DAYS' | 'EXPIRED';

function getAuthHeaders(): Record<string, string> {
  const session = loadOfflineAuthSession();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (session?.accessToken) {
    headers.Authorization = `Bearer ${session.accessToken}`;
  }
  return headers;
}

export default function AdminDriversPage() {
  const { dir, locale, isRtl, t } = useLanguage();
  const [driversList, setDriversList] = React.useState<EnrichedDriver[]>([]);
  const [search, setSearch] = React.useState('');
  const [watchdogFilter, setWatchdogFilter] =
    React.useState<WatchdogFilter>('ALL');
  const [showForm, setShowForm] = React.useState(false);
  const [editingDriver, setEditingDriver] =
    React.useState<EnrichedDriver | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadDrivers = React.useCallback(async () => {
    setError(null);
    try {
      const res = await fetch('/api/v1/admin/drivers', {
        headers: getAuthHeaders(),
        cache: 'no-store',
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      const data = (await res.json()) as { drivers: EnrichedDriver[] };
      setDriversList(data.drivers ?? []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load drivers');
    }
  }, []);

  React.useEffect(() => {
    void loadDrivers();
  }, [loadDrivers]);

  const handleSaveDriver = async (payload: DriverFormPayload) => {
    setSubmitting(true);
    setError(null);
    try {
      const method = payload.id ? 'PATCH' : 'POST';
      const res = await fetch('/api/v1/admin/drivers', {
        method,
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      setShowForm(false);
      setEditingDriver(null);
      await loadDrivers();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save driver');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteDriver = async (id: string) => {
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/admin/drivers?id=${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
          headers: getAuthHeaders(),
        }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      await loadDrivers();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to delete driver');
    }
  };

  const expiredCount = driversList.filter((d) => d.isExpired).length;
  const expiring30Count = driversList.filter(
    (d) => d.expiringWithin30Days
  ).length;

  const filtered = driversList.filter((d) => {
    if (watchdogFilter === 'EXPIRED' && !d.isExpired) return false;
    if (watchdogFilter === 'EXPIRING_30_DAYS' && !d.expiringWithin30Days)
      return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      d.fullNameEn.toLowerCase().includes(q) ||
      d.fullNameAr.toLowerCase().includes(q) ||
      d.identityNumber.toLowerCase().includes(q) ||
      d.licenseNumber.toLowerCase().includes(q)
    );
  });

  return (
    <div dir={dir} className="min-h-screen overflow-x-hidden bg-surface-pure text-slate-deep">
      <AppHeader portalMode="ADMIN" />

      <RoleGate allowedRoles={['ADMIN']}>
        <main className="mx-auto max-w-6xl space-y-6 px-5 py-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-extrabold text-slate-deep">
                {t('admin.drivers')}
              </h1>
              <p className="mt-1 text-sm font-semibold text-slate-600">
                {isRtl
                  ? 'إدارة السائقين، الهويات، ومراقب انتهاء الصلاحية خلال ٣٠ يوماً'
                  : 'Driver profiles, KSA identity verification & 30-day expiry watchdog'}
              </p>
            </div>

            <Button
              type="button"
              variant="primary"
              onClick={() => {
                setEditingDriver(null);
                setShowForm(true);
              }}
            >
              <Plus className="h-5 w-5" />
              <span>{isRtl ? 'إضافة سائق' : 'Add Driver'}</span>
            </Button>
          </div>

          {/* 30-Day Compliance Watchdog Banner */}
          {(expiredCount > 0 || expiring30Count > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-offline-amber bg-offline-amber-light p-4">
              <div className="flex items-center gap-3">
                <AlertTriangle className="h-6 w-6 shrink-0 text-offline-amber" />
                <p className="text-sm font-extrabold text-slate-deep">
                  {isRtl
                    ? `مراقب الامتثال: ${expiredCount} منتهي الصلاحية • ${expiring30Count} ينتهي خلال ٣٠ يوماً`
                    : `Compliance Watchdog: ${expiredCount} Expired • ${expiring30Count} Expiring within 30 days`}
                </p>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border-2 border-red-600 bg-red-50 p-4 text-sm font-bold text-red-700"
            >
              {error}
            </div>
          )}

          {showForm && (
            <DriverFormCard
              initialDriver={editingDriver}
              submitting={submitting}
              onSubmit={handleSaveDriver}
              onCancel={() => {
                setShowForm(false);
                setEditingDriver(null);
              }}
            />
          )}

          {/* Search & Watchdog Filter */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  isRtl
                    ? 'ابحث باسم السائق أو رقم الهوية أو الرخصة...'
                    : 'Search by driver name, ID number, or license...'
                }
                className="min-h-[52px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure ps-12 pe-4 text-sm font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
              />
            </div>

            {(
              [
                { id: 'ALL', label: isRtl ? 'الكل' : 'All' },
                {
                  id: 'EXPIRING_30_DAYS',
                  label: isRtl ? 'ينتهي خلال ٣٠ يوماً' : 'Expiring ≤ 30d',
                },
                { id: 'EXPIRED', label: isRtl ? 'منتهي' : 'Expired' },
              ] as Array<{ id: WatchdogFilter; label: string }>
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setWatchdogFilter(f.id)}
                className={`min-h-[52px] rounded-xl border-2 px-4 text-xs font-extrabold ${
                  watchdogFilter === f.id
                    ? 'border-saudi-green bg-saudi-green text-surface-pure'
                    : 'border-slate-300 bg-surface-muted text-slate-deep'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Driver Cards */}
          {filtered.length === 0 ? (
            <section className="rounded-2xl border-2 border-dashed border-slate-300 bg-surface-muted p-10 text-center">
              <Users className="mx-auto h-10 w-10 text-slate-400" />
              <p className="mt-3 text-base font-extrabold text-slate-deep">
                {isRtl
                  ? 'لا يوجد سائقون مسجلون حالياً'
                  : 'No drivers registered yet'}
              </p>
              <p className="mt-1 text-sm font-medium text-slate-600">
                {isRtl
                  ? 'اضغط على "إضافة سائق" لتسجيل أول سائق.'
                  : 'Click "Add Driver" to register your first KSA driver.'}
              </p>
            </section>
          ) : (
            <section className="grid gap-4 md:grid-cols-2">
              {filtered.map((d) => (
                <article
                  key={d.id}
                  className="rounded-2xl border-2 border-slate-200 bg-surface-pure p-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h2 className="break-words text-base font-extrabold text-slate-deep">
                        {getLocalizedLabel(d.fullNameAr, d.fullNameEn, locale)}
                      </h2>
                      <p className="mt-0.5 break-words text-xs font-bold text-slate-500">
                        {d.identityType} • {d.identityNumber} • {d.nationality}
                      </p>
                    </div>

                    {d.isExpired ? (
                      <span className="rounded-full bg-red-600 px-3 py-1 text-xs font-extrabold text-surface-pure">
                        {isRtl ? 'منتهي الصلاحية' : 'EXPIRED'}
                      </span>
                    ) : d.expiringWithin30Days ? (
                      <span className="rounded-full bg-offline-amber px-3 py-1 text-xs font-extrabold text-surface-pure">
                        {d.daysUntilEarliestExpiry}d
                      </span>
                    ) : (
                      <span className="rounded-full bg-saudi-green-light px-3 py-1 text-xs font-extrabold text-saudi-green-dark">
                        {isRtl ? 'ساري' : 'COMPLIANT'}
                      </span>
                    )}
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <dt className="font-bold text-slate-500">
                        {isRtl ? 'انتهاء الرخصة' : 'License Expiry'}
                      </dt>
                      <dd className="font-bold text-slate-deep" dir="ltr">
                        {d.licenseExpiryDate}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-bold text-slate-500">
                        {isRtl ? 'انتهاء الإقامة' : 'Iqama Expiry'}
                      </dt>
                      <dd className="font-bold text-slate-deep" dir="ltr">
                        {d.iqamaExpiryDate ?? '-'}
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-200 pt-3">
                    <Link
                      href={`/manifests?createKashaf=1&driverId=${encodeURIComponent(d.id)}`}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-saudi-green px-3 text-xs font-extrabold text-white hover:bg-saudi-green-dark"
                    >
                      <FileText className="h-4 w-4" />
                      <span>{isRtl ? 'إنشاء كشف' : 'Create Kashaf'}</span>
                    </Link>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setEditingDriver(d);
                        setShowForm(true);
                      }}
                    >
                      <Edit3 className="h-4 w-4" />
                      <span>{isRtl ? 'تعديل' : 'Edit'}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void handleDeleteDriver(d.id)}
                    >
                      <Trash2 className="h-4 w-4 text-red-600" />
                      <span>{isRtl ? 'حذف' : 'Delete'}</span>
                    </Button>
                  </div>
                </article>
              ))}
            </section>
          )}
        </main>
      </RoleGate>
    </div>
  );
}
