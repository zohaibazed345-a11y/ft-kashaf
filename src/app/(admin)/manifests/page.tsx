'use client';

import * as React from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import { RoleGate } from '@/components/auth/role-gate';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/components/providers/language-provider';
import { useAuth } from '@/components/providers/auth-provider';
import { loadOfflineAuthSession } from '@/lib/offline/auth-session';
import { KSA_BORDER_CROSSINGS } from '@/lib/compliance/ksa-corridors';
import {
  formatKashafDateTime,
  formatWeightKg,
  getLocalizedLabel,
} from '@/lib/i18n/formatters';
import { generateKashafPdfBlob } from '@/lib/pdf/kashaf-pdf';
import { saveKashafPdfLocally } from '@/lib/native/file-share-bridge';
import { AdminDispatchCard } from '@/components/admin/admin-dispatch-card';
import type { InspectionChecklist } from '@/db/schema';

interface AdminManifestItem {
  id: string;
  manifestNumber: string;
  status: string;
  originCity: string;
  destinationCity: string;
  borderCrossing: string | null;
  cargoDescriptionAr: string;
  cargoDescriptionEn: string | null;
  totalWeightKg: string;
  sealNumber: string | null;
  sha256Hash: string | null;
  pdfBlobUrl: string | null;
  createdAt: string;
  customerName?: string | null;
  tripDate?: string | null;
  tripTime?: string | null;
  notes?: string | null;
  inspectionChecklist?: InspectionChecklist | null;
  passengers?: Array<{
    fullName: string;
    passportNo: string;
    nationality: string;
    visaType: string;
  }>;
  driver: {
    id: string;
    fullNameAr: string;
    fullNameEn: string;
    identityType: string;
    identityNumber: string;
    nationality: string;
    licenseNumber: string;
    licenseExpiryDate: string;
  };
  vehicle: {
    id: string;
    plateNumberAr: string;
    plateNumberEn: string;
    plateType: string;
    chassisNumber: string;
    sequenceNumber: string;
  };
}

const STATUS_OPTIONS = [
  'ALL',
  'DRAFT',
  'ISSUED',
  'IN_TRANSIT',
  'CHECKPOINT_PASSED',
  'COMPLETED',
  'CANCELLED',
] as const;

function getAuthHeaders(): Record<string, string> {
  const session = loadOfflineAuthSession();
  const headers: Record<string, string> = {};
  if (session?.accessToken) {
    headers.Authorization = `Bearer ${session.accessToken}`;
  }
  return headers;
}

export default function AdminManifestsPage() {
  const { dir, locale, isRtl, t } = useLanguage();
  const { user } = useAuth();
  const [items, setItems] = React.useState<AdminManifestItem[]>([]);
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<string>('ALL');
  const [borderFilter, setBorderFilter] = React.useState<string>('ALL');
  const [verifyState, setVerifyState] = React.useState<
    Record<string, 'VERIFIED' | 'UNVERIFIED'>
  >({});
  const [error, setError] = React.useState<string | null>(null);
  const [initialDriverId, setInitialDriverId] = React.useState<string | null>(null);
  const [defaultCreateOpen, setDefaultCreateOpen] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const dId = params.get('driverId');
    const createFlag = params.get('createKashaf');
    if (dId) setInitialDriverId(dId);
    if (createFlag === '1' || createFlag === 'true' || dId) {
      setDefaultCreateOpen(true);
    }
  }, []);

  const loadManifests = React.useCallback(async () => {
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (borderFilter !== 'ALL') params.set('borderCrossing', borderFilter);
      if (search.trim()) params.set('search', search.trim());

      const res = await fetch(`/api/v1/admin/manifests?${params.toString()}`, {
        headers: getAuthHeaders(),
        cache: 'no-store',
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      const data = (await res.json()) as { manifests: AdminManifestItem[] };
      setItems(data.manifests ?? []);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to load manifests archive'
      );
    }
  }, [statusFilter, borderFilter, search]);

  React.useEffect(() => {
    void loadManifests();
  }, [loadManifests]);

  const handleExportCsv = async () => {
    try {
      const res = await fetch('/api/v1/admin/manifests?format=csv', {
        headers: getAuthHeaders(),
        cache: 'no-store',
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ft-kashaf-umrah-manifests.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Ignore network errors
    }
  };

  const handleDownloadPdf = async (mf: AdminManifestItem) => {
    if (mf.pdfBlobUrl) {
      window.open(mf.pdfBlobUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    const generated = await generateKashafPdfBlob({
      manifestNumber: mf.manifestNumber,
      status: mf.status,
      issuedAt: mf.createdAt,
      company: {
        id: user?.companyId ?? 'company',
        nameAr: t('brand.company'),
        nameEn: 'FT International Services',
        crNumber: '-',
        tgaLicenseNumber: '-',
      },
      driver: mf.driver,
      vehicle: mf.vehicle,
      route: {
        originCity: mf.originCity,
        destinationCity: mf.destinationCity,
        borderCrossing: mf.borderCrossing,
      },
      cargo: {
        descriptionAr: mf.cargoDescriptionAr,
        descriptionEn: mf.cargoDescriptionEn,
        totalWeightKg: mf.totalWeightKg,
        sealNumber: mf.sealNumber,
      },
      trip: {
        tripDate: mf.tripDate,
        tripTime: mf.tripTime,
        customerName: mf.customerName ?? mf.cargoDescriptionEn ?? mf.cargoDescriptionAr,
        notes: mf.notes,
      },
      passengers: mf.passengers ?? [],
      inspectionChecklist: mf.inspectionChecklist ?? null,
    });

    await saveKashafPdfLocally({
      fileName: mf.manifestNumber,
      pdfBytes: generated.pdfBytes,
    });
  };

  const handleVerifyHash = async (mf: AdminManifestItem) => {
    if (!mf.sha256Hash) {
      setVerifyState((prev) => ({ ...prev, [mf.id]: 'UNVERIFIED' }));
      return;
    }

    try {
      const res = await fetch(`/api/v1/verify/${mf.sha256Hash}`);
      const data = (await res.json()) as { verified?: boolean };
      setVerifyState((prev) => ({
        ...prev,
        [mf.id]: res.ok && data.verified ? 'VERIFIED' : 'UNVERIFIED',
      }));
    } catch {
      setVerifyState((prev) => ({ ...prev, [mf.id]: 'UNVERIFIED' }));
    }
  };

  return (
    <div dir={dir} className="min-h-screen overflow-x-hidden bg-surface-pure text-slate-deep">
      <AppHeader portalMode="ADMIN" />

      <RoleGate allowedRoles={['ADMIN']}>
        <main className="mx-auto max-w-6xl space-y-6 px-5 py-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-extrabold text-slate-deep">
                {t('admin.manifests')}
              </h1>
              <p className="mt-1 text-sm font-semibold text-slate-600">
                {isRtl
                  ? 'أرشيف كشوف نقل المعتمرين، التحقق من بصمة SHA-256، وتصدير CSV / PDF'
                  : 'Umrah Kashaf manifest archive, SHA-256 verification, and CSV / PDF export'}
              </p>
            </div>

            <Button
              type="button"
              variant="secondary"
              onClick={() => void handleExportCsv()}
            >
              <FileSpreadsheet className="h-5 w-5" />
              <span>{t('admin.export_csv')}</span>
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

          {/* Admin Create Kashaf & Bulk Passenger Upload */}
          <AdminDispatchCard
            onDispatched={loadManifests}
            initialDriverId={initialDriverId}
            defaultOpen={defaultCreateOpen}
          />

          {/* Filters */}
          <div className="grid gap-3 md:grid-cols-3">
            <div className="relative">
              <Search className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  isRtl
                    ? 'بحث برقم الكشف أو السائق أو اللوحة...'
                    : 'Search manifest serial, driver, or plate...'
                }
                className="min-h-[52px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure ps-12 pe-4 text-sm font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-h-[52px] rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-sm font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            >
              {STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <select
              value={borderFilter}
              onChange={(e) => setBorderFilter(e.target.value)}
              className="min-h-[52px] rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-sm font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
            >
              <option value="ALL">
                {isRtl ? 'كل المنافذ الحدودية' : 'All Border Crossings'}
              </option>
              {KSA_BORDER_CROSSINGS.map((b) => (
                <option key={b.code} value={b.nameEn}>
                  {getLocalizedLabel(b.nameAr, b.nameEn, locale)}
                </option>
              ))}
            </select>
          </div>

          {items.length === 0 ? (
            <section className="rounded-2xl border-2 border-dashed border-slate-300 bg-surface-muted p-10 text-center">
              <FileText className="mx-auto h-10 w-10 text-slate-400" />
              <p className="mt-3 text-base font-extrabold text-slate-deep">
                {isRtl
                  ? 'لا توجد كشوف نقل مسجلة بعد'
                  : 'No Kashaf manifests archived yet'}
              </p>
            </section>
          ) : (
            <section className="space-y-4">
              {items.map((mf) => {
                const vStatus = verifyState[mf.id];
                return (
                  <article
                    key={mf.id}
                    className="rounded-2xl border-2 border-slate-200 bg-surface-pure p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p
                          className="break-words text-lg font-extrabold text-saudi-green-dark"
                          dir="ltr"
                        >
                          {mf.manifestNumber}
                        </p>
                        <p className="mt-0.5 break-words text-sm font-bold text-slate-deep">
                          {mf.originCity} → {mf.destinationCity}
                          {mf.borderCrossing ? ` (${mf.borderCrossing})` : ''}
                        </p>
                        <p className="mt-1 break-words text-xs font-semibold text-slate-600">
                          {getLocalizedLabel(
                            mf.driver.fullNameAr,
                            mf.driver.fullNameEn,
                            locale
                          )}{' '}
                          • {mf.vehicle.plateNumberEn} •{' '}
                          {formatWeightKg(mf.totalWeightKg, locale)} •{' '}
                          {formatKashafDateTime(mf.createdAt, locale)}
                        </p>
                      </div>

                      <span className="rounded-full bg-saudi-green-light px-3 py-1 text-xs font-extrabold text-saudi-green-dark">
                        {mf.status}
                      </span>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void handleDownloadPdf(mf)}
                      >
                        <Download className="h-4 w-4 text-saudi-green" />
                        <span>{t('admin.export_pdf')}</span>
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void handleVerifyHash(mf)}
                      >
                        <ShieldCheck className="h-4 w-4 text-saudi-green" />
                        <span>
                          {isRtl ? 'تحقق من SHA-256' : 'Verify SHA-256'}
                        </span>
                      </Button>

                      {vStatus === 'VERIFIED' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-saudi-green px-3 py-1 text-xs font-extrabold text-surface-pure">
                          <CheckCircle2 className="h-4 w-4" />
                          {isRtl ? 'موثّق' : 'VERIFIED'}
                        </span>
                      )}

                      {vStatus === 'UNVERIFIED' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-offline-amber px-3 py-1 text-xs font-extrabold text-surface-pure">
                          <ShieldAlert className="h-4 w-4" />
                          {isRtl ? 'غير موثّق' : 'UNVERIFIED'}
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </section>
          )}
        </main>
      </RoleGate>
    </div>
  );
}
