'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  FileText,
  MapPin,
  RefreshCw,
  Route,
  Settings,
  Truck,
  Users,
} from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import { RoleGate } from '@/components/auth/role-gate';
import { KpiCard } from '@/components/admin/kpi-card';
import { DriverSessionsCard } from '@/components/admin/driver-sessions-card';
import { CompaniesCard } from '@/components/admin/companies-card';
import { DriverDirectoryCard } from '@/components/admin/driver-directory-card';
import {
  AuditLogTable,
  type AuditLogRow,
} from '@/components/admin/audit-log-table';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/components/providers/language-provider';
import { loadOfflineAuthSession } from '@/lib/offline/auth-session';

interface AdminOverviewResponse {
  ok: boolean;
  generatedAt: string;
  counts: {
    activeVehicles: number;
    totalVehicles: number;
    totalDrivers: number;
    expiringSoon: number;
  };
  manifests: {
    total: number;
    issued: number;
    inTransit: number;
    draft: number;
  };
  telemetry: {
    moving: number;
    idle: number;
    offline: number;
  };
  recentAuditLogs: AuditLogRow[];
}

const DASHBOARD_REFRESH_INTERVAL_MS = 15_000;

export default function AdminDashboardPage() {
  const { dir, isRtl, t } = useLanguage();
  const [data, setData] = React.useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [refreshTrigger, setRefreshTrigger] = React.useState(0);

  const fetchOverview = React.useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const session = loadOfflineAuthSession();
        const headers: Record<string, string> = {};
        if (session?.accessToken) {
          headers.Authorization = `Bearer ${session.accessToken}`;
        }

        const res = await fetch('/api/v1/admin/overview', {
          headers,
          cache: 'no-store',
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const json = (await res.json()) as AdminOverviewResponse;
        setData(json);
        if (!silent) setError(null);
      } catch (err: unknown) {
        if (!silent) {
          setError(
            err instanceof Error
              ? err.message
              : isRtl
                ? 'تعذر تحميل بيانات لوحة التحكم'
                : 'Unable to load dashboard metrics'
          );
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [isRtl]
  );

  React.useEffect(() => {
    void fetchOverview();
    const timer = window.setInterval(() => {
      void fetchOverview({ silent: true });
    }, DASHBOARD_REFRESH_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [fetchOverview]);

  const handleCardMutated = React.useCallback(() => {
    setRefreshTrigger((prev) => prev + 1);
    void fetchOverview({ silent: true });
  }, [fetchOverview]);

  const quickLinks = [
    { href: '/fleet', label: t('admin.fleet'), icon: Truck },
    { href: '/manifests', label: t('admin.manifests'), icon: FileText },
    { href: '/routes', label: t('admin.routes'), icon: Route },
    { href: '/settings', label: t('admin.settings'), icon: Settings },
  ];

  return (
    <div dir={dir} className="min-h-screen overflow-x-hidden bg-surface-pure text-slate-deep">
      <AppHeader portalMode="ADMIN" />

      <RoleGate allowedRoles={['ADMIN']}>
        <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-5 sm:py-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-2xl font-extrabold text-slate-deep">
                {t('admin.dashboard')}
              </h1>
              <p className="mt-1 text-sm font-semibold text-slate-600">
                {t('brand.company')} — {t('brand.tgaCheckpoint')}
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={() => {
                setRefreshTrigger((prev) => prev + 1);
                void fetchOverview();
              }}
            >
              <RefreshCw className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} />
              <span>{isRtl ? 'ڈیٹا تازہ کریں' : 'Refresh Metrics'}</span>
            </Button>
          </div>

          <DriverSessionsCard
            onMutated={handleCardMutated}
            refreshTrigger={refreshTrigger}
          />
          <DriverDirectoryCard
            onMutated={handleCardMutated}
            refreshTrigger={refreshTrigger}
          />
          <CompaniesCard
            onMutated={handleCardMutated}
            refreshTrigger={refreshTrigger}
          />

          {error && (
            <div
              role="alert"
              className="rounded-xl border-2 border-offline-amber bg-offline-amber-light p-4 text-sm font-bold text-slate-deep"
            >
              {error}
            </div>
          )}

          {/* 30-Day Expiring Credentials Alert */}
          {(data?.counts.expiringSoon ?? 0) > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-offline-amber bg-offline-amber-light p-4">
              <div className="flex items-center gap-3">
                <AlertTriangle className="h-6 w-6 shrink-0 text-offline-amber" />
                <p className="text-sm font-extrabold text-slate-deep">
                  {isRtl
                    ? `تنبيه امتثال: ${data?.counts.expiringSoon} سائق(ين) تنتهي رخصتهم أو إقامتهم خلال ٣٠ يوماً.`
                    : `Compliance Alert: ${data?.counts.expiringSoon} driver(s) have licenses or Iqamas expiring within 30 days.`}
                </p>
              </div>
              <Link href="/drivers">
                <Button variant="warning">{t('admin.expiry_alerts')}</Button>
              </Link>
            </div>
          )}

          {/* Primary KPI Cards */}
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label={t('admin.fleet')}
              value={data?.counts.activeVehicles ?? 0}
              icon={Truck}
              badgeText={`${data?.counts.totalVehicles ?? 0} ${isRtl ? 'إجمالي' : 'Total'}`}
              badgeTone="green"
              href="/fleet"
              actionLabel={isRtl ? 'إدارة الأسطول' : 'Manage Fleet'}
            />
            <KpiCard
              label={t('admin.drivers')}
              value={data?.counts.totalDrivers ?? 0}
              icon={Users}
              badgeText={
                (data?.counts.expiringSoon ?? 0) > 0
                  ? `${data?.counts.expiringSoon} ${t('admin.expiry_alerts')}`
                  : undefined
              }
              badgeTone="amber"
              href="/drivers"
              actionLabel={isRtl ? 'إدارة السائقين' : 'Manage Drivers'}
            />
            <KpiCard
              label={t('admin.manifests')}
              value={data?.manifests.total ?? 0}
              icon={FileText}
              badgeText={`${data?.manifests.issued ?? 0} ${isRtl ? 'صادر' : 'Issued'}`}
              badgeTone="green"
              href="/manifests"
              actionLabel={isRtl ? 'عرض الكشوف' : 'View Manifests'}
            />
            <KpiCard
              label={isRtl ? 'التتبع الحي (GPS)' : 'Live GPS Telemetry'}
              value={data?.telemetry.moving ?? 0}
              icon={MapPin}
              badgeText={`${t('gps.IDLE')}: ${data?.telemetry.idle ?? 0} • ${t('gps.OFFLINE')}: ${data?.telemetry.offline ?? 0}`}
              badgeTone="slate"
              href="/live-map"
              actionLabel={isRtl ? 'خريطة الأسطول' : 'Live Fleet Map'}
            />
          </section>

          {/* Quick Navigation */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {quickLinks.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex min-h-[56px] items-center justify-center gap-2 rounded-xl border-2 border-slate-200 bg-surface-muted px-4 py-3 text-sm font-extrabold text-slate-deep hover:border-saudi-green hover:text-saudi-green"
                >
                  <Icon className="h-5 w-5 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </section>

          {/* Audit Logs Feed */}
          <AuditLogTable logs={data?.recentAuditLogs ?? []} />
        </main>
      </RoleGate>
    </div>
  );
}
