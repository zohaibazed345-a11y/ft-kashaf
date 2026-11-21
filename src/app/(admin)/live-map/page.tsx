'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import { Pause, Play, RefreshCw } from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import { RoleGate } from '@/components/auth/role-gate';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/components/providers/language-provider';
import { loadOfflineAuthSession } from '@/lib/offline/auth-session';
import type { LiveFleetUnit } from '@/app/api/v1/admin/live-fleet/route';

const LiveFleetMap = dynamic(
  () => import('@/components/admin/live-fleet-map'),
  { ssr: false }
);

type StatusFilter = 'ALL' | 'MOVING' | 'IDLE' | 'OFFLINE';

export default function AdminLiveMapPage() {
  const { dir, isRtl, t } = useLanguage();
  const [fleet, setFleet] = React.useState<LiveFleetUnit[]>([]);
  const [filter, setFilter] = React.useState<StatusFilter>('ALL');
  const [polling, setPolling] = React.useState(true);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const fetchFleet = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const session = loadOfflineAuthSession();
      const headers: Record<string, string> = {};
      if (session?.accessToken) {
        headers.Authorization = `Bearer ${session.accessToken}`;
      }
      const res = await fetch('/api/v1/admin/live-fleet', { headers });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      const json = (await res.json()) as { fleet: LiveFleetUnit[] };
      setFleet(json.fleet ?? []);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to load live fleet map'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void fetchFleet();
  }, [fetchFleet]);

  React.useEffect(() => {
    if (!polling) return;
    const timer = setInterval(() => {
      void fetchFleet();
    }, 12000);
    return () => clearInterval(timer);
  }, [polling, fetchFleet]);

  const filteredFleet =
    filter === 'ALL'
      ? fleet
      : fleet.filter((unit) => unit.trackingStatus === filter);

  const filters: StatusFilter[] = ['ALL', 'MOVING', 'IDLE', 'OFFLINE'];

  return (
    <div dir={dir} className="min-h-screen bg-surface-pure text-slate-deep">
      <AppHeader portalMode="ADMIN" />

      <RoleGate allowedRoles={['ADMIN']}>
        <main className="mx-auto max-w-6xl space-y-5 px-5 py-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-extrabold text-slate-deep">
                {isRtl
                  ? 'خريطة تتبع الأسطول الحية (OpenStreetMap)'
                  : 'Live Fleet GPS Map (OpenStreetMap)'}
              </h1>
              <p className="mt-1 text-sm font-semibold text-slate-600">
                {isRtl
                  ? 'تحديث تلقائي كل ١٢ ثانية بدون أي واجهات خرائط مدفوعة'
                  : 'Auto-polling every 12 seconds — 100% free OpenStreetMap tiles'}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPolling((prev) => !prev)}
              >
                {polling ? (
                  <Pause className="h-5 w-5" />
                ) : (
                  <Play className="h-5 w-5" />
                )}
                <span>
                  {polling
                    ? isRtl
                      ? 'إيقاف التحديث'
                      : 'Pause Polling'
                    : isRtl
                      ? 'استئناف التحديث'
                      : 'Resume Polling'}
                </span>
              </Button>

              <Button
                type="button"
                variant="primary"
                disabled={loading}
                onClick={() => void fetchFleet()}
              >
                <RefreshCw
                  className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`}
                />
                <span>{isRtl ? 'تحديث الآن' : 'Refresh'}</span>
              </Button>
            </div>
          </div>

          {/* Status Filters */}
          <div className="flex flex-wrap gap-2">
            {filters.map((f) => {
              const active = filter === f;
              return (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`min-h-[44px] rounded-xl border-2 px-4 py-1.5 text-xs font-extrabold transition-colors ${
                    active
                      ? 'border-saudi-green bg-saudi-green text-surface-pure'
                      : 'border-slate-300 bg-surface-muted text-slate-deep hover:border-saudi-green'
                  }`}
                >
                  {f === 'ALL'
                    ? isRtl
                      ? 'الكل'
                      : 'All'
                    : t(`gps.${f}`)}
                </button>
              );
            })}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border-2 border-offline-amber bg-offline-amber-light p-4 text-sm font-bold text-slate-deep"
            >
              {error}
            </div>
          )}

          <LiveFleetMap fleet={filteredFleet} />
        </main>
      </RoleGate>
    </div>
  );
}
