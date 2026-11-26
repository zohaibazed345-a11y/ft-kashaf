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

type StatusFilter = 'ALL' | 'ONLINE' | 'SIGNAL_DELAYED' | 'LOCATION_OFF' | 'MOVING' | 'IDLE' | 'OFFLINE';

function formatLiveDuration(sinceIso: string | null, serverNowMs: number): string {
  if (!sinceIso) return '0s';
  const sinceMs = Date.parse(sinceIso);
  if (Number.isNaN(sinceMs)) return '0s';
  const totalSec = Math.max(0, Math.floor((serverNowMs - sinceMs) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

const SIGNAL_DELAYED_THRESHOLD_MS = 25_000;
const STALE_OFFLINE_THRESHOLD_MS = 120_000;
const LIVE_MAP_POLL_INTERVAL_MS = 10_000;

export default function AdminLiveMapPage() {
  const { dir, isRtl, t } = useLanguage();
  const [fleet, setFleet] = React.useState<LiveFleetUnit[]>([]);
  const [filter, setFilter] = React.useState<StatusFilter>('ALL');
  const [polling, setPolling] = React.useState(true);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = React.useState(0);
  const [tickNowMs, setTickNowMs] = React.useState(() => Date.now());

  const fetchFleet = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const session = loadOfflineAuthSession();
      const headers: Record<string, string> = {};
      if (session?.accessToken) {
        headers.Authorization = `Bearer ${session.accessToken}`;
      }
      const res = await fetch('/api/v1/admin/live-fleet', {
        headers,
        cache: 'no-store',
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      const json = (await res.json()) as { fleet: LiveFleetUnit[]; serverTime?: string };
      if (json.serverTime) {
        const parsedServer = Date.parse(json.serverTime);
        if (!Number.isNaN(parsedServer)) {
          setServerOffsetMs(parsedServer - Date.now());
        }
      }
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
    const ticker = setInterval(() => {
      setTickNowMs(Date.now());
    }, 1000);
    return () => clearInterval(ticker);
  }, []);

  React.useEffect(() => {
    if (!polling) return;
    const timer = setInterval(() => {
      void fetchFleet();
    }, LIVE_MAP_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [polling, fetchFleet]);

  const serverNowMs = tickNowMs + serverOffsetMs;

  const getLiveStatus = (u: LiveFleetUnit) => {
    const isLocOff = u.locationState === 'OFF' || Boolean(u.locationOffSince);
    const lastSeenMs = u.lastSeenAt ? Date.parse(u.lastSeenAt) : NaN;
    const ageMs = Number.isNaN(lastSeenMs)
      ? null
      : Math.max(0, serverNowMs - lastSeenMs);
    const isOffline =
      !isLocOff &&
      (u.telemetryStatus === 'OFFLINE' ||
        ageMs === null ||
        ageMs > STALE_OFFLINE_THRESHOLD_MS);
    const isDelayed =
      !isLocOff &&
      !isOffline &&
      ageMs !== null &&
      ageMs > SIGNAL_DELAYED_THRESHOLD_MS;
    return {
      isLocOff,
      isOffline,
      isDelayed,
      isOnline: !isLocOff && !isOffline && !isDelayed && ageMs !== null,
    };
  };

  const counts = React.useMemo(() => {
    let online = 0;
    let delayed = 0;
    let locOff = 0;
    let offline = 0;
    for (const u of fleet) {
      const s = getLiveStatus(u);
      if (s.isLocOff) locOff += 1;
      else if (s.isOffline) offline += 1;
      else if (s.isDelayed) delayed += 1;
      else online += 1;
    }
    return { online, delayed, locOff, offline };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fleet, serverNowMs]);

  const filteredFleet =
    filter === 'ALL'
      ? fleet
      : filter === 'ONLINE'
        ? fleet.filter((u) => getLiveStatus(u).isOnline)
        : filter === 'SIGNAL_DELAYED'
          ? fleet.filter((u) => getLiveStatus(u).isDelayed)
          : filter === 'LOCATION_OFF'
            ? fleet.filter((u) => getLiveStatus(u).isLocOff)
            : filter === 'OFFLINE'
              ? fleet.filter((u) => getLiveStatus(u).isOffline)
              : fleet.filter((unit) => unit.trackingStatus === filter);

  const filters: StatusFilter[] = [
    'ALL',
    'ONLINE',
    'SIGNAL_DELAYED',
    'LOCATION_OFF',
    'OFFLINE',
    'MOVING',
    'IDLE',
  ];

  return (
    <div dir={dir} className="min-h-screen overflow-x-hidden bg-surface-pure text-slate-deep">
      <AppHeader portalMode="ADMIN" />

      <RoleGate allowedRoles={['ADMIN']}>
        <main className="mx-auto max-w-6xl space-y-5 px-5 py-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-2xl font-extrabold text-slate-deep">
                {isRtl
                  ? 'خريطة تتبع الأسطول الحية (OpenStreetMap)'
                  : 'Live Fleet GPS Map (OpenStreetMap)'}
              </h1>
              <p className="mt-1 text-sm font-semibold text-slate-600">
                {isRtl
                  ? 'تحديث تلقائي كل ١٠ ثوانٍ بدون أي واجهات خرائط مدفوعة'
                  : 'Auto-polling every 10 seconds — 100% free OpenStreetMap tiles'}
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

          {/* Summary & Status Filters */}
          <div className="flex flex-wrap gap-2">
            {filters.map((f) => {
              const active = filter === f;
              const label =
                f === 'ALL'
                  ? `${isRtl ? 'الكل' : 'All'} (${fleet.length})`
                  : f === 'ONLINE'
                    ? `${isRtl ? 'متصل' : 'Online'} (${counts.online})`
                    : f === 'SIGNAL_DELAYED'
                      ? `${isRtl ? 'تأخر الإشارة' : 'Signal Delayed'} (${counts.delayed})`
                      : f === 'LOCATION_OFF'
                        ? `${isRtl ? 'الموقع مغلق' : 'Location Off'} (${counts.locOff})`
                        : f === 'OFFLINE'
                          ? `${isRtl ? 'غير متصل' : 'Offline'} (${counts.offline})`
                          : t(`gps.${f}`);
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
                  {label}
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

          {/* Live Driver Telemetry Cards with Ticking Duration Counters */}
          {filteredFleet.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredFleet.map((u) => {
                const s = getLiveStatus(u);
                const locOffDuration = s.isLocOff
                  ? formatLiveDuration(u.locationOffSince ?? u.lastSeenAt, serverNowMs)
                  : null;
                const delayedDuration = s.isDelayed
                  ? formatLiveDuration(u.signalDelayedSince ?? u.lastSeenAt, serverNowMs)
                  : null;
                return (
                  <div
                    key={u.driverId}
                    className="flex flex-col justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-extrabold text-slate-deep">
                          {isRtl ? u.fullNameAr : u.fullNameEn}
                        </p>
                        <p className="truncate text-xs font-semibold text-slate-500">
                          {u.vehicle ? u.vehicle.plateNumberEn : '—'} • {u.mobileNumber}
                        </p>
                      </div>
                      {s.isOnline && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-800">
                          <span className="h-2 w-2 rounded-full bg-emerald-500" />
                          {isRtl ? 'مباشر' : 'Online'}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {s.isLocOff && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-extrabold text-red-800">
                          {isRtl ? 'الموقع مغلق' : 'Location Off'} • {locOffDuration}
                        </span>
                      )}
                      {s.isDelayed && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-900">
                          {isRtl ? 'تأخر الإشارة' : 'Signal Delayed'} • {delayedDuration}
                        </span>
                      )}
                      {s.isOffline && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-extrabold text-slate-700">
                          {u.lastSeenAt
                            ? `${isRtl ? 'غير متصل' : 'Offline'} • ${formatLiveDuration(u.lastSeenAt, serverNowMs)}`
                            : isRtl
                              ? 'غير متصل • لا توجد إشارة'
                              : 'Offline • No Signal Yet'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <LiveFleetMap fleet={filteredFleet} />
        </main>
      </RoleGate>
    </div>
  );
}
