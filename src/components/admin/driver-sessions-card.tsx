'use client';

import * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  PowerOff,
  RefreshCw,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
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
  const { locale, isRtl } = useLanguage();
  const tr = (ur: string, en: string, ar: string) =>
    locale === 'ar-SA' ? ar : locale === 'ur-PK' ? ur : en;

  const [pending, setPending] = React.useState<DriverSessionItem[]>([]);
  const [active, setActive] = React.useState<DriverSessionItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  // Accessible Accordion for Active Sessions (collapsed by default to keep dashboard clean & safe)
  const [activeExpanded, setActiveExpanded] = React.useState(false);

  // Individual single-session confirmation state
  const [confirmCloseId, setConfirmCloseId] = React.useState<string | null>(null);

  // Strict 2-step modal for "Close All Sessions"
  const [showCloseAllModal, setShowCloseAllModal] = React.useState(false);
  const [closeAllConfirmInput, setCloseAllConfirmInput] = React.useState('');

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
        setConfirmCloseId(null);
        if (action === 'CLOSE_ALL') {
          setShowCloseAllModal(false);
          setCloseAllConfirmInput('');
        }
        onMutated?.();
      }
    } finally {
      setBusyId(null);
    }
  };

  const canConfirmCloseAll =
    closeAllConfirmInput.trim().toUpperCase() === 'CLOSE ALL';
  const totalSessionsToClose = active.length + pending.length;

  return (
    <section className="rounded-2xl border-2 border-[#162657]/20 bg-white p-4 shadow-sm sm:p-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-extrabold text-[#162657]">
              {tr(
                'ڈرائیور لاگ ان منظوری اور فعال سیشنز',
                'Driver Login Approvals & Active Sessions',
                'موافقات دخول السائقين والجلسات النشطة'
              )}
            </h2>
            <span className="inline-flex items-center rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-xs font-extrabold text-[#162657]">
              {tr(
                `فعال (${active.length})`,
                `Active (${active.length})`,
                `نشط (${active.length})`
              )}
            </span>
            {pending.length > 0 && (
              <span className="inline-flex items-center rounded-full bg-[#FFF3E8] px-2.5 py-0.5 text-xs font-extrabold text-[#F47C20]">
                {tr(
                  `زیر التواء (${pending.length})`,
                  `Pending (${pending.length})`,
                  `بانتظار الموافقة (${pending.length})`
                )}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs font-semibold text-slate-600">
            {tr(
              'منظور شدہ ڈرائیور مستقل لاگ ان رہتے ہیں جب تک آپ تصدیق کے ساتھ سیشن بند نہ کریں',
              'Approved drivers stay persistently logged in until explicitly closed with confirmation',
              'يبقى السائقون المعتمدون مسجلين بشكل دائم حتى يتم إغلاق جلستهم بالتأكيد'
            )}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchSessions()}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border-2 border-[#162657] bg-white px-3 text-xs font-extrabold text-[#162657] hover:bg-[#EEF2FF]"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{tr('تازہ کریں', 'Refresh', 'تحديث')}</span>
          </button>
          {totalSessionsToClose > 0 && (
            <button
              type="button"
              disabled={busyId === 'ALL'}
              onClick={() => {
                setCloseAllConfirmInput('');
                setShowCloseAllModal(true);
              }}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border-2 border-red-600 bg-red-50 px-3 text-xs font-extrabold text-red-700 hover:bg-red-600 hover:text-white"
            >
              <PowerOff className="h-4 w-4" />
              <span>
                {tr('سب سیشن بند کریں', 'Close All Sessions', 'إغلاق جميع الجلسات')}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Pending Approval Requests (always visible when any exist so admins never miss a login request) */}
      <div className="mt-4 space-y-2">
        <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-[#F47C20]">
          <Clock className="h-4 w-4" />
          <span>
            {tr(
              `منظوری کی درخواستیں (${pending.length})`,
              `Pending Approval Requests (${pending.length})`,
              `طلبات الموافقة المعلقة (${pending.length})`
            )}
          </span>
        </p>

        {pending.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 py-3 text-xs font-semibold text-slate-500">
            {tr(
              'فی الحال کوئی زیر التواء درخواست نہیں ہے۔',
              'No pending Iqama login requests right now.',
              'لا توجد طلبات دخول معلقة حالياً.'
            )}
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
                    {isRtl && item.driverNameAr ? item.driverNameAr : item.driverNameEn}{' '}
                    <span className="text-xs font-bold text-slate-600" dir="ltr">
                      ({item.iqamaNumber})
                    </span>
                  </p>
                  <p className="break-words text-xs font-semibold text-slate-600">
                    {item.plateNumberEn || tr('کوئی گاڑی نہیں', 'No Vehicle', 'بدون مركبة')} •{' '}
                    <span dir="ltr">{item.mobileNumber}</span>
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void handleAction('APPROVE', item.id)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#F47C20] px-4 text-xs font-black text-white hover:bg-[#D9650F] disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{tr('منظور کریں', 'Approve', 'موافقة')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void handleAction('REJECT', item.id)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border-2 border-red-600 bg-white px-3 text-xs font-black text-red-700 hover:bg-red-600 hover:text-white disabled:opacity-60"
                  >
                    <XCircle className="h-4 w-4" />
                    <span>{tr('مسترد', 'Reject', 'رفض')}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Active Persistent Driver Sessions — Collapsible Accessible Accordion */}
      <div className="mt-5 overflow-hidden rounded-xl border-2 border-[#162657]/20 bg-[#F8FAFC]">
        <button
          type="button"
          id="active-sessions-accordion-trigger"
          aria-expanded={activeExpanded}
          aria-controls="active-sessions-accordion-panel"
          onClick={() => setActiveExpanded((prev) => !prev)}
          className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-3 text-start transition-colors hover:bg-[#EEF2FF]/70"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-[#162657]" />
            <span className="text-xs font-black uppercase tracking-wider text-[#162657]">
              {tr(
                `فعال ڈرائیور سیشنز (${active.length})`,
                `Active Driver Sessions (${active.length})`,
                `جلسات السائقين النشطة (${active.length})`
              )}
            </span>
            <span className="rounded-full bg-[#162657] px-2 py-0.5 text-[11px] font-extrabold text-white">
              {active.length}
            </span>
            {pending.length > 0 && (
              <span className="rounded-full bg-[#F47C20] px-2 py-0.5 text-[11px] font-extrabold text-white">
                {tr(
                  `${pending.length} زیر التواء`,
                  `${pending.length} Pending`,
                  `${pending.length} معلق`
                )}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5 text-xs font-bold text-[#162657]">
            <span className="hidden sm:inline">
              {activeExpanded
                ? tr('چھپائیں', 'Hide', 'إخفاء')
                : tr('دیکھیں', 'Expand', 'عرض')}
            </span>
            <ChevronDown
              className={`h-4 w-4 transition-transform duration-200 ${
                activeExpanded ? 'rotate-180' : ''
              }`}
            />
          </div>
        </button>

        <div
          id="active-sessions-accordion-panel"
          role="region"
          aria-labelledby="active-sessions-accordion-trigger"
          className={`grid transition-all duration-200 ease-in-out ${
            activeExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
          }`}
        >
          <div className="overflow-hidden">
            <div className="border-t border-slate-200 bg-white p-3 sm:p-4">
              {active.length === 0 ? (
                <p className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 py-3 text-xs font-semibold text-slate-500">
                  {tr(
                    'کوئی فعال ڈرائیور سیشن موجود نہیں۔',
                    'No active driver sessions.',
                    'لا توجد جلسات سائقين نشطة.'
                  )}
                </p>
              ) : (
                <div className="space-y-2">
                  {active.map((item) => {
                    const lastSeenMs = item.lastSeenAt
                      ? Date.parse(item.lastSeenAt)
                      : NaN;
                    const ageSec = Number.isNaN(lastSeenMs)
                      ? null
                      : Math.max(0, Math.floor((Date.now() - lastSeenMs) / 1000));
                    const isLocationOff = item.trackingStatus === 'LOCATION_OFF';
                    const isDelayed =
                      !isLocationOff && (ageSec === null || ageSec > 25);
                    const coordsLabel =
                      item.lastLat && item.lastLng
                        ? `${Number(item.lastLat).toFixed(5)}, ${Number(item.lastLng).toFixed(5)}`
                        : null;
                    const isConfirming = confirmCloseId === item.id;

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
                              {isRtl && item.driverNameAr
                                ? item.driverNameAr
                                : item.driverNameEn}{' '}
                              <span className="text-xs font-bold text-slate-600" dir="ltr">
                                ({item.iqamaNumber})
                              </span>
                            </p>
                            {isLocationOff ? (
                              <span className="shrink-0 rounded-md bg-red-600 px-2 py-0.5 text-[11px] font-black text-white">
                                {tr('موبائل لوکیشن بند ہے', 'Location Off', 'الموقع مغلق')}
                              </span>
                            ) : isDelayed ? (
                              <span className="shrink-0 rounded-md bg-amber-500 px-2 py-0.5 text-[11px] font-black text-white">
                                {tr('سگنل تاخیر', 'Signal Delayed', 'تأخر الإشارة')}
                              </span>
                            ) : (
                              <span className="shrink-0 rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-black text-white">
                                {tr(
                                  `لائیو • ${ageSec}s پہلے`,
                                  `LIVE • ${ageSec}s ago`,
                                  `مباشر • قبل ${ageSec}ث`
                                )}
                              </span>
                            )}
                          </div>
                          <p className="break-words text-xs font-semibold text-slate-600">
                            {item.plateNumberEn ||
                              tr('کوئی گاڑی نہیں', 'No Vehicle', 'بدون مركبة')}{' '}
                            • {item.vehicleModel || 'Umrah Fleet'}
                            {coordsLabel ? ` • GPS: ${coordsLabel}` : ''}
                          </p>
                        </div>

                        {/* Safe 2-step inline confirmation for single-session termination */}
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          {isConfirming ? (
                            <>
                              <button
                                type="button"
                                disabled={busyId === item.id}
                                onClick={() => void handleAction('CLOSE', item.id)}
                                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-red-600 px-3.5 text-xs font-black text-white hover:bg-red-700 disabled:opacity-60"
                              >
                                <PowerOff className="h-4 w-4" />
                                <span>
                                  {busyId === item.id
                                    ? tr('بند ہو رہا ہے...', 'Closing...', 'جاري الإغلاق...')
                                    : tr('تصدیق کریں', 'Confirm Close', 'تأكيد الإغلاق')}
                                </span>
                              </button>
                              <button
                                type="button"
                                disabled={busyId === item.id}
                                onClick={() => setConfirmCloseId(null)}
                                className="inline-flex min-h-[40px] items-center rounded-xl border-2 border-slate-300 bg-white px-3 text-xs font-extrabold text-slate-700 hover:bg-slate-100"
                              >
                                {tr('منسوخ', 'Cancel', 'إلغاء')}
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => setConfirmCloseId(item.id)}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#162657] px-4 text-xs font-black text-white hover:bg-red-600 disabled:opacity-60"
                            >
                              <PowerOff className="h-4 w-4" />
                              <span>
                                {tr('سیشن بند کریں', 'Close Session', 'إغلاق الجلسة')}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Strict 2-Step Confirmation Modal for "Close All Sessions" */}
      {showCloseAllModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="close-all-sessions-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border-2 border-red-600 bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <h3
                  id="close-all-sessions-title"
                  className="text-base font-extrabold text-slate-deep"
                >
                  {tr(
                    'تمام فعال سیشنز بند کریں؟',
                    'Close All Active Driver Sessions?',
                    'إغلاق جميع جلسات السائقين النشطة؟'
                  )}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={() => {
                  setShowCloseAllModal(false);
                  setCloseAllConfirmInput('');
                }}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs font-bold text-red-900">
              {tr(
                `یہ عمل فوری طور پر ${active.length} فعال ڈرائیور(ز) اور ${pending.length} زیر التواء درخواست(وں) کو لاگ آؤٹ کر دے گا اور ان کی لائیو GPS ٹریکنگ روک دے گا۔`,
                `This will immediately disconnect ${active.length} active driver(s)${pending.length > 0 ? ` and ${pending.length} pending request(s)` : ''}, logging them out and stopping live GPS streaming until re-approved.`,
                `سيؤدي هذا فوراً إلى فصل ${active.length} سائق(ين) نشط(ين)${pending.length > 0 ? ` و ${pending.length} طلب(ات) معلقة` : ''} وإيقاف التتبع الحي حتى إعادة الموافقة.`
              )}
            </div>

            <div className="mt-4 space-y-1.5">
              <label
                htmlFor="close-all-confirm-input"
                className="block text-xs font-extrabold text-slate-700"
              >
                {tr(
                  'تصدیق کے لیے نیچے CLOSE ALL ٹائپ کریں:',
                  'Type CLOSE ALL below to confirm:',
                  'اكتب CLOSE ALL أدناه للتأكيد:'
                )}
              </label>
              <input
                id="close-all-confirm-input"
                type="text"
                dir="ltr"
                autoComplete="off"
                value={closeAllConfirmInput}
                onChange={(e) => setCloseAllConfirmInput(e.target.value)}
                placeholder="CLOSE ALL"
                className="min-h-[46px] w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-extrabold tracking-wider text-slate-deep focus:border-red-600 focus:outline-none"
              />
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={busyId === 'ALL'}
                onClick={() => {
                  setShowCloseAllModal(false);
                  setCloseAllConfirmInput('');
                }}
                className="inline-flex min-h-[44px] items-center rounded-xl border-2 border-slate-300 bg-white px-4 text-xs font-extrabold text-slate-700 hover:bg-slate-100"
              >
                {tr('منسوخ کریں', 'Cancel', 'إلغاء')}
              </button>
              <button
                type="button"
                disabled={!canConfirmCloseAll || busyId === 'ALL'}
                onClick={() => void handleAction('CLOSE_ALL')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-red-600 px-4 text-xs font-black text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <PowerOff className="h-4 w-4" />
                <span>
                  {busyId === 'ALL'
                    ? tr('بند ہو رہا ہے...', 'Closing All...', 'جاري الإغلاق...')
                    : tr(
                        `تمام (${totalSessionsToClose}) سیشن بند کریں`,
                        `Confirm Close All (${totalSessionsToClose})`,
                        `تأكيد إغلاق الكل (${totalSessionsToClose})`
                      )}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
