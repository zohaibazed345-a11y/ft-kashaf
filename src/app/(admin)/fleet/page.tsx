'use client';

import * as React from 'react';
import { Edit3, Plus, Search, Trash2, Truck } from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import { RoleGate } from '@/components/auth/role-gate';
import {
  VehicleFormCard,
  type VehicleFormPayload,
} from '@/components/admin/vehicle-form-card';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/components/providers/language-provider';
import { loadOfflineAuthSession } from '@/lib/offline/auth-session';
import type { Vehicle } from '@/db/schema';

type StatusFilter = 'ALL' | 'ACTIVE' | 'MAINTENANCE' | 'INACTIVE';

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

export default function AdminFleetPage() {
  const { dir, isRtl, t } = useLanguage();
  const [vehiclesList, setVehiclesList] = React.useState<Vehicle[]>([]);
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>('ALL');
  const [showForm, setShowForm] = React.useState(false);
  const [editingVehicle, setEditingVehicle] = React.useState<Vehicle | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadVehicles = React.useCallback(async () => {
    setError(null);
    try {
      const res = await fetch('/api/v1/admin/vehicles', {
        headers: getAuthHeaders(),
        cache: 'no-store',
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      const data = (await res.json()) as { vehicles: Vehicle[] };
      setVehiclesList(data.vehicles ?? []);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to load fleet vehicles'
      );
    }
  }, []);

  React.useEffect(() => {
    void loadVehicles();
  }, [loadVehicles]);

  const handleSaveVehicle = async (payload: VehicleFormPayload) => {
    setSubmitting(true);
    setError(null);
    try {
      const method = payload.id ? 'PATCH' : 'POST';
      const res = await fetch('/api/v1/admin/vehicles', {
        method,
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      setShowForm(false);
      setEditingVehicle(null);
      await loadVehicles();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save vehicle');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteOrRetire = async (id: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/vehicles?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      await loadVehicles();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to remove vehicle');
    }
  };

  const filtered = vehiclesList.filter((v) => {
    if (statusFilter !== 'ALL' && v.status !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      v.plateNumberEn.toLowerCase().includes(q) ||
      v.plateNumberAr.toLowerCase().includes(q) ||
      (v.vehicleModel ?? '').toLowerCase().includes(q) ||
      (v.vehicleColor ?? '').toLowerCase().includes(q) ||
      (v.operatingCardNumber ?? '').toLowerCase().includes(q) ||
      v.chassisNumber.toLowerCase().includes(q) ||
      v.sequenceNumber.toLowerCase().includes(q)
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
                {t('admin.fleet')}
              </h1>
              <p className="mt-1 text-sm font-semibold text-slate-600">
                {isRtl
                  ? 'إدارة المركبات واللوحات السعودية المزدوجة وأرقام الهيكل'
                  : 'Saudi dual-language vehicle registry, VIN, and sequence governance'}
              </p>
            </div>

            <Button
              type="button"
              variant="primary"
              onClick={() => {
                setEditingVehicle(null);
                setShowForm(true);
              }}
            >
              <Plus className="h-5 w-5" />
              <span>{isRtl ? 'إضافة مركبة' : 'Add Vehicle'}</span>
            </Button>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border-2 border-red-600 bg-red-50 p-4 text-sm font-bold text-red-700"
            >
              {error}
            </div>
          )}

          {showForm && (
            <VehicleFormCard
              initialVehicle={editingVehicle}
              submitting={submitting}
              onSubmit={handleSaveVehicle}
              onCancel={() => {
                setShowForm(false);
                setEditingVehicle(null);
              }}
            />
          )}

          {/* Search & Status Filter */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  isRtl
                    ? 'ابحث باللوحة أو رقم الهيكل أو التسلسلي...'
                    : 'Search by plate, VIN, or sequence number...'
                }
                className="min-h-[52px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure ps-12 pe-4 text-sm font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
              />
            </div>

            {(['ALL', 'ACTIVE', 'MAINTENANCE', 'INACTIVE'] as StatusFilter[]).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`min-h-[52px] rounded-xl border-2 px-4 text-xs font-extrabold ${
                    statusFilter === st
                      ? 'border-saudi-green bg-saudi-green text-surface-pure'
                      : 'border-slate-300 bg-surface-muted text-slate-deep'
                  }`}
                >
                  {st}
                </button>
              )
            )}
          </div>

          {/* Vehicle Cards */}
          {filtered.length === 0 ? (
            <section className="rounded-2xl border-2 border-dashed border-slate-300 bg-surface-muted p-10 text-center">
              <Truck className="mx-auto h-10 w-10 text-slate-400" />
              <p className="mt-3 text-base font-extrabold text-slate-deep">
                {isRtl
                  ? 'لا توجد مركبات مسجلة حالياً'
                  : 'No fleet vehicles registered yet'}
              </p>
              <p className="mt-1 text-sm font-medium text-slate-600">
                {isRtl
                  ? 'اضغط على "إضافة مركبة" لتسجيل أول مركبة في الأسطول.'
                  : 'Click "Add Vehicle" to register your first KSA fleet vehicle.'}
              </p>
            </section>
          ) : (
            <section className="grid gap-4 md:grid-cols-2">
              {filtered.map((v) => (
                <article
                  key={v.id}
                  className="rounded-2xl border-2 border-slate-200 bg-surface-pure p-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="text-lg font-extrabold text-slate-deep" dir="ltr">
                          {v.plateNumberEn}
                        </span>
                        <span className="text-lg font-extrabold text-saudi-green-dark" dir="rtl">
                          {v.plateNumberAr}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs font-bold text-slate-500">
                        {v.vehicleModel || 'Hyundai STARIA'}
                        {v.modelYear && !(v.vehicleModel ?? '').includes(String(v.modelYear))
                          ? ` • ${v.modelYear}`
                          : ''}
                        {v.vehicleColor ? ` • ${v.vehicleColor}` : ''}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-3 py-1 text-xs font-extrabold ${
                        v.status === 'ACTIVE'
                          ? 'bg-saudi-green-light text-saudi-green-dark'
                          : v.status === 'MAINTENANCE'
                            ? 'bg-offline-amber-light text-offline-amber'
                            : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {v.status}
                    </span>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <dt className="font-bold text-slate-500">
                        {isRtl ? 'بطاقة التشغيل (TGA)' : 'TGA Operation Card'}
                      </dt>
                      <dd className="font-extrabold text-saudi-green-dark" dir="ltr">
                        {v.operatingCardNumber || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-bold text-slate-500">
                        {isRtl ? 'صلاحية البطاقة' : 'Card Validity'}
                      </dt>
                      <dd className="font-bold text-slate-deep" dir="ltr">
                        {v.operatingCardIssueDate || v.operatingCardExpiryDate
                          ? `${String(v.operatingCardIssueDate ?? '—').slice(0, 10)} → ${String(v.operatingCardExpiryDate ?? '—').slice(0, 10)}`
                          : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-bold text-slate-500">VIN</dt>
                      <dd className="font-bold text-slate-deep" dir="ltr">
                        {v.chassisNumber}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-bold text-slate-500">
                        {t('ksa.sequence_number')}
                      </dt>
                      <dd className="font-bold text-slate-deep" dir="ltr">
                        {v.sequenceNumber}
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-4 flex gap-2 border-t border-slate-200 pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setEditingVehicle(v);
                        setShowForm(true);
                      }}
                    >
                      <Edit3 className="h-4 w-4" />
                      <span>{isRtl ? 'تعديل' : 'Edit'}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void handleDeleteOrRetire(v.id)}
                    >
                      <Trash2 className="h-4 w-4 text-red-600" />
                      <span>{isRtl ? 'إيقاف / حذف' : 'Retire / Delete'}</span>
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
