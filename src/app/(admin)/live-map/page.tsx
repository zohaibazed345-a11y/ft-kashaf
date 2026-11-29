'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import {
  AlertTriangle,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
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

type StatusFilter =
  | 'ALL'
  | 'MOVING'
  | 'IDLE'
  | 'OVERSPEED'
  | 'LOCATION_OFF'
  | 'OFFLINE';

const SIGNAL_DELAYED_THRESHOLD_MS = 25_000;
const STALE_OFFLINE_THRESHOLD_MS = 120_000;
const LIVE_MAP_POLL_INTERVAL_MS = 4_000;
const OVERSPEED_KMH = 135;

export default function AdminLiveMapPage() {
  const { dir, locale } = useLanguage();
  const [fleet, setFleet] = React.useState<LiveFleetUnit[]>([]);
  const [filter, setFilter] = React.useState<StatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = React.useState('');
  const [selectedDriverId, setSelectedDriverId] = React.useState<string | null>(
    null
  );
  const [polling, setPolling] = React.useState(true);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = React.useState(0);
  const [tickNowMs, setTickNowMs] = React.useState(() => Date.now());
  const abortControllerRef = React.useRef<AbortController | null>(null);

  const fetchFleet = React.useCallback(async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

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
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      const json = (await res.json()) as {
        fleet: LiveFleetUnit[];
        serverTime?: string;
      };
      if (controller.signal.aborted) return;
      if (json.serverTime) {
        const parsedServer = Date.parse(json.serverTime);
        if (!Number.isNaN(parsedServer)) {
          setServerOffsetMs(parsedServer - Date.now());
        }
      }
      setFleet(json.fleet ?? []);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setError(
        err instanceof Error ? err.message : 'Failed to load live fleet map'
      );
    } finally {
      if (abortControllerRef.current === controller) {
        setLoading(false);
      }
    }
  }, []);

  React.useEffect(() => {
    void fetchFleet();
    return () => {
      abortControllerRef.current?.abort();
    };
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

  const classifyUnit = React.useCallback(
    (u: LiveFleetUnit) => {
      const isLocOff = u.locationState === 'OFF' || Boolean(u.locationOffSince);
      const lastSeenMs = u.lastSeenAt ? Date.parse(u.lastSeenAt) : NaN;
      const ageMs = Number.isNaN(lastSeenMs)
        ? null
        : Math.max(0, serverNowMs - lastSeenMs);
      const isOffline =
        !isLocOff &&
        (u.telemetryStatus === 'OFFLINE' ||
          u.trackingStatus === 'OFFLINE' ||
          ageMs === null ||
          ageMs > STALE_OFFLINE_THRESHOLD_MS);
      const isOverspeed =
        !isLocOff &&
        !isOffline &&
        u.trackingStatus === 'MOVING' &&
        u.lastSpeedKmh !== null &&
        u.lastSpeedKmh >= OVERSPEED_KMH;
      const isMoving = !isLocOff && !isOffline && u.trackingStatus === 'MOVING';
      const isDelayed =
        !isLocOff &&
        !isOffline &&
        ageMs !== null &&
        ageMs > SIGNAL_DELAYED_THRESHOLD_MS;
      const isIdle = !isLocOff && !isOffline && (!isMoving || isDelayed);
      return { isLocOff, isOffline, isOverspeed, isMoving, isIdle };
    },
    [serverNowMs]
  );

  const counts = React.useMemo(() => {
    let moving = 0;
    let idle = 0;
    let overspeed = 0;
    let locOff = 0;
    let offline = 0;
    for (const u of fleet) {
      const c = classifyUnit(u);
      if (c.isOverspeed) overspeed += 1;
      if (c.isLocOff) locOff += 1;
      else if (c.isOffline) offline += 1;
      else if (c.isMoving) moving += 1;
      else idle += 1;
    }
    return { moving, idle, overspeed, locOff, offline };
  }, [fleet, classifyUnit]);

  const filteredFleet = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return fleet.filter((u) => {
      const c = classifyUnit(u);
      if (filter === 'MOVING' && !c.isMoving) return false;
      if (filter === 'IDLE' && !c.isIdle) return false;
      if (filter === 'OVERSPEED' && !c.isOverspeed) return false;
      if (filter === 'LOCATION_OFF' && !c.isLocOff) return false;
      if (filter === 'OFFLINE' && !c.isOffline) return false;
      if (!q) return true;
      return (
        u.fullNameEn.toLowerCase().includes(q) ||
        u.fullNameAr.toLowerCase().includes(q) ||
        u.mobileNumber.toLowerCase().includes(q) ||
        (u.vehicle?.plateNumberEn ?? '').toLowerCase().includes(q) ||
        (u.vehicle?.plateNumberAr ?? '').toLowerCase().includes(q) ||
        (u.vehicle?.operatingCardNumber ?? '').toLowerCase().includes(q)
      );
    });
  }, [fleet, filter, searchQuery, classifyUnit]);

  const labels = {
    title:
      locale === 'ar-SA'
        ? 'مركز القيادة الحية للأسطول (60fps • قمر صناعي)'
        : locale === 'ur-PK'
          ? 'لائیو فلیٹ کمانڈ میپ (60fps • ارتھ ویو)'
          : 'Live Fleet Command Map (60fps Earth View)',
    subtitle:
      locale === 'ar-SA'
        ? 'تتبع تنبؤي فائق السلاسة كل ٤ ثوانٍ مع عرض القمر الصناعي ونقاط التفتيش السعودية'
        : locale === 'ur-PK'
          ? 'ہر 4 سیکنڈ میں 60fps لائیو اپ ڈیٹ، سیٹلائٹ ویو اور سعودی چیک پوسٹس'
          : '60fps dead-reckoning telemetry every 4s • Satellite Earth View • KSA Checkpoints',
    pause:
      locale === 'ar-SA'
        ? 'إيقاف التحديث'
        : locale === 'ur-PK'
          ? 'روکیں'
          : 'Pause',
    resume:
      locale === 'ar-SA'
        ? 'استئناف'
        : locale === 'ur-PK'
          ? 'جاری رکھیں'
          : 'Resume',
    refresh:
      locale === 'ar-SA'
        ? 'تحديث'
        : locale === 'ur-PK'
          ? 'ریفریش'
          : 'Refresh',
    searchPlaceholder:
      locale === 'ar-SA'
        ? 'ابحث باللوحة أو السائق أو بطاقة التشغيل...'
        : locale === 'ur-PK'
          ? 'پلیٹ، ڈرائیور یا TGA کارڈ تلاش کریں...'
          : 'Search plate, driver, or TGA card...',
  };

  const filterChips: Array<{
    key: StatusFilter;
    label: string;
    count: number;
    tone: string;
  }> = [
    {
      key: 'ALL',
      label:
        locale === 'ar-SA' ? 'الكل' : locale === 'ur-PK' ? 'سب' : 'All',
      count: fleet.length,
      tone: 'border-[#162657] bg-[#162657] text-white',
    },
    {
      key: 'MOVING',
      label:
        locale === 'ar-SA'
          ? 'متحرك'
          : locale === 'ur-PK'
            ? 'رواں دواں'
            : 'Moving',
      count: counts.moving,
      tone: 'border-emerald-600 bg-emerald-600 text-white',
    },
    {
      key: 'IDLE',
      label:
        locale === 'ar-SA'
          ? 'متوقف'
          : locale === 'ur-PK'
            ? 'رکا ہوا'
            : 'Idle',
      count: counts.idle,
      tone: 'border-amber-500 bg-amber-500 text-white',
    },
    {
      key: 'OVERSPEED',
      label:
        locale === 'ar-SA'
          ? 'تجاوز السرعة'
          : locale === 'ur-PK'
            ? 'تیز رفتاری'
            : 'Overspeed',
      count: counts.overspeed,
      tone: 'border-red-600 bg-red-600 text-white',
    },
    ...(counts.locOff > 0
      ? [
          {
            key: 'LOCATION_OFF' as StatusFilter,
            label:
              locale === 'ar-SA'
                ? 'الموقع مغلق'
                : locale === 'ur-PK'
                  ? 'لوکیشن بند'
                  : 'Location Off',
            count: counts.locOff,
            tone: 'border-red-700 bg-red-700 text-white',
          },
        ]
      : []),
    {
      key: 'OFFLINE',
      label:
        locale === 'ar-SA'
          ? 'غير متصل'
          : locale === 'ur-PK'
            ? 'آف لائن'
            : 'Offline',
      count: counts.offline,
      tone: 'border-slate-600 bg-slate-600 text-white',
    },
  ];

  return (
    <div
      dir={dir}
      className="min-h-screen overflow-x-hidden bg-[#F5F7FB] text-slate-deep"
    >
      <AppHeader portalMode="ADMIN" />

      <RoleGate allowedRoles={['ADMIN']}>
        <main className="mx-auto max-w-7xl space-y-4 px-4 py-5 sm:px-6">
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-500" />
                <h1 className="text-xl font-extrabold text-[#162657] sm:text-2xl">
                  {labels.title}
                </h1>
              </div>
              <p className="mt-0.5 text-xs font-semibold text-slate-600 sm:text-sm">
                {labels.subtitle}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="hidden items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-700 sm:inline-flex">
                <Radio className="h-3.5 w-3.5" />
                {polling ? '4s LIVE' : 'PAUSED'}
              </span>

              <Button
                type="button"
                variant="outline"
                onClick={() => setPolling((prev) => !prev)}
              >
                {polling ? (
                  <Pause className="h-4 w-4" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                <span>{polling ? labels.pause : labels.resume}</span>
              </Button>

              <Button
                type="button"
                variant="primary"
                disabled={loading}
                onClick={() => void fetchFleet()}
              >
                <RefreshCw
                  className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
                />
                <span>{labels.refresh}</span>
              </Button>
            </div>
          </div>

          {/* Floating Fleet Summary & Quick Filter + Search HUD Bar */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {filterChips.map((chip) => {
                const active = filter === chip.key;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setFilter(chip.key)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border-2 px-3 py-1.5 text-xs font-extrabold transition-all ${
                      active
                        ? chip.tone
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-[#162657]'
                    }`}
                  >
                    {chip.key === 'OVERSPEED' && chip.count > 0 && (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {chip.label} ({chip.count})
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={labels.searchPlaceholder}
                className="w-full rounded-xl border-2 border-slate-200 bg-slate-50 py-2 ps-9 pe-8 text-xs font-bold text-slate-deep placeholder:text-slate-400 focus:border-[#162657] focus:bg-white focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-3.5 text-sm font-bold text-amber-900"
            >
              {error}
            </div>
          )}

          {/* 60fps Earth-View Command Map + Telemetry HUD */}
          <LiveFleetMap
            fleet={filteredFleet}
            serverNowMs={serverNowMs}
            selectedDriverId={selectedDriverId}
            onSelectDriver={setSelectedDriverId}
          />
        </main>
      </RoleGate>
    </div>
  );
}
