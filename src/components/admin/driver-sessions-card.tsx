'use client';

import * as React from 'react';
import { CheckCircle2, Clock, PowerOff, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import { useLanguage } from '@/components/providers/language-provider';
import { loadOfflineAuthSession } from '@/lib/offline/auth-session';

interface DriverSessionItem {
  id: string;
  driverId: string;
  iqamaNumber: string;
  status: string;
  deviceInfo: string | null;
  requestedAt: string;
  approvedAt: string | null;
  driverNameEn: string;
  driverNameAr: string;
  mobileNumber: string;
  trackingStatus: string | null;
  lastLat: string | null;
  lastLng: string | null;
  lastSeenAt: string | null;
  plateNumberEn: string | null;
  vehicleModel: string | null;
}

export interface DriverSessionsCardProps {
  onMutated?: () => void;
  refreshTrigger?: number;
}

export function DriverSessionsCard({
  onMutated,
  refreshTrigger = 0,
}: DriverSessionsCardProps) {
  const { isRtl } = useLanguage();
  const [pending, setPending] = React.useState<DriverSessionItem[]>([]);
  const [active, setActive] = React.useState<DriverSessionItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const authHeaders = React.useCallback((): Record<string, string> => {
    const session = loadOfflineAuthSession();
    return session?.accessToken
      ? {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.accessToken}`,
        }
      : { 'Content-Type': 'application/json' };
  }, []);

  const fetchSessions = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/admin/driver-sessions', {
        headers: authHeaders(),
        cache: 'no-store',
      });
      if (res.ok) {
        const json = (await res.json()) as {
          pending?: DriverSessionItem[];
          active?: DriverSessionItem[];
        };
        setPending(json.pending ?? []);
        setActive(json.active ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  React.useEffect(() => {
    void fetchSessions();
  }, [fetchSessions, refreshTrigger]);

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      void fetchSessions();
    }, 8000);
    return () => window.clearInterval(timer);
  }, [fetchSessions]);

  const handleAction = async (
    action: 'APPROVE' | 'REJECT' | 'CLOSE' | 'CLOSE_ALL',
    sessionId?: string
  ) => {
    setBusyId(sessionId ?? 'ALL');
    try {
      const res = await fetch('/api/v1/admin/driver-sessions', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(sessionId ? { action, sessionId } : { action }),
      });
      await fetchSessions();
      if (res.ok) {
        onMutated?.();
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-2xl border-2 border-[#162657]/20 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-[#162657]">
            {isRtl
              ? 'ڈرائیور لاگ ان منظوری اور فعال سیشنز'
              : 'Driver Login Approvals & Active Sessions'}
          </h2>
          <p className="text-xs font-semibold text-slate-600">
            {isRtl
              ? 'منظور شدہ ڈرائیور مستقل لاگ ان رہتے ہیں جب تک آپ سیشن بند نہ کریں'
              : 'Approved drivers stay persistently logged in until you explicitly close their session'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchSessions()}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border-2 border-[#162657] bg-white px-3 text-xs font-extrabold text-[#162657] hover:bg-[#EEF2FF] hover:text-[#162657]"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{isRtl ? 'تازہ کریں' : 'Refresh'}</span>
          </button>
          {(active.length > 0 || pending.length > 0) && (
            <button
              type="button"
              disabled={busyId === 'ALL'}
              onClick={() => void handleAction('CLOSE_ALL')}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-red-600 px-3 text-xs font-extrabold text-white hover:bg-red-700 hover:text-white"
            >
              <PowerOff className="h-4 w-4" />
              <span>{isRtl ? 'سب سیشن بند کریں' : 'Close All Sessions'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Pending Approval Requests */}
      <div className="mt-4 space-y-2">
        <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-[#F47C20]">
          <Clock className="h-4 w-4" />
          <span>
            {isRtl
              ? `منظوری کی درخواستیں (${pending.length})`
              : `Pending Approval Requests (${pending.length})`}
          </span>
        </p>

        {pending.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 py-3 text-xs font-semibold text-slate-500">
            {isRtl
              ? 'فی الحال کوئی زیر التواء درخواست نہیں ہے۔'
              : 'No pending Iqama login requests right now.'}
          </p>
        ) : (
          <div className="space-y-2">
            {pending.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-[#F47C20] bg-[#FFF3E8] px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-extrabold text-[#162657]">
                    {item.driverNameEn} ({item.iqamaNumber})
                  </p>
                  <p className="break-words text-xs font-semibold text-slate-600">
                    {item.plateNumberEn || 'No Vehicle'} • {item.mobileNumber}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void handleAction('APPROVE', item.id)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#F47C20] px-4 text-xs font-black text-white hover:bg-[#D9650F] hover:text-white disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{isRtl ? 'منظور کریں' : 'Approve'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void handleAction('REJECT', item.id)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border-2 border-red-600 bg-white px-3 text-xs font-black text-red-700 hover:bg-red-600 hover:text-white disabled:opacity-60"
                  >
                    <XCircle className="h-4 w-4" />
                    <span>{isRtl ? 'مسترد' : 'Reject'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Active Persistent Driver Sessions */}
      <div className="mt-5 space-y-2">
        <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-[#162657]">
          <ShieldAlert className="h-4 w-4 text-[#162657]" />
          <span>
            {isRtl
              ? `فعال ڈرائیور سیشنز (${active.length})`
              : `Active Driver Sessions (${active.length})`}
          </span>
        </p>

        {active.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 py-3 text-xs font-semibold text-slate-500">
            {isRtl
              ? 'کوئی فعال ڈرائیور سیشن موجود نہیں۔'
              : 'No active driver sessions.'}
          </p>
        ) : (
          <div className="space-y-2">
            {active.map((item) => {
              const lastSeenMs = item.lastSeenAt ? Date.parse(item.lastSeenAt) : NaN;
              const ageSec = Number.isNaN(lastSeenMs)
                ? null
                : Math.max(0, Math.floor((Date.now() - lastSeenMs) / 1000));
              const isLocationOff = item.trackingStatus === 'LOCATION_OFF';
              const isDelayed = !isLocationOff && (ageSec === null || ageSec > 25);
              const coordsLabel =
                item.lastLat && item.lastLng
                  ? `${Number(item.lastLat).toFixed(5)}, ${Number(item.lastLng).toFixed(5)}`
                  : null;

              return (
                <div
                  key={item.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 px-4 py-3 ${
                    isLocationOff
                      ? 'border-red-600 bg-red-50'
                      : isDelayed
                        ? 'border-amber-500 bg-amber-50'
                        : 'border-[#162657]/25 bg-[#EEF2FF]'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="break-words text-sm font-extrabold text-[#162657]">
                        {item.driverNameEn} ({item.iqamaNumber})
                      </p>
                      {isLocationOff ? (
                        <span className="shrink-0 rounded-md bg-red-600 px-2 py-0.5 text-[11px] font-black text-white">
                          {isRtl ? 'موبائل لوکیشن بند ہے' : 'Location Off'}
                        </span>
                      ) : isDelayed ? (
                        <span className="shrink-0 rounded-md bg-amber-500 px-2 py-0.5 text-[11px] font-black text-white">
                          {isRtl ? 'سگنل تاخیر' : 'Signal Delayed'}
                        </span>
                      ) : (
                        <span className="shrink-0 rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-black text-white">
                          {isRtl
                            ? `لائیو • ${ageSec}s پہلے`
                            : `LIVE • ${ageSec}s ago`}
                        </span>
                      )}
                    </div>
                    <p className="break-words text-xs font-semibold text-slate-600">
                      {item.plateNumberEn || 'No Vehicle'} • {item.vehicleModel || 'Umrah Fleet'}
                      {coordsLabel ? ` • GPS: ${coordsLabel}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void handleAction('CLOSE', item.id)}
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-[#162657] px-4 text-xs font-black text-white hover:bg-red-600 hover:text-white disabled:opacity-60"
                  >
                    <PowerOff className="h-4 w-4" />
                    <span>{isRtl ? 'سیشن بند کریں' : 'Close Session'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
