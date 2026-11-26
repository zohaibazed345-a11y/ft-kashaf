'use client';

import * as React from 'react';
import { CalendarPlus, Users, XCircle } from 'lucide-react';
import { useLanguage } from '@/components/providers/language-provider';
import { loadOfflineAuthSession } from '@/lib/offline/auth-session';

interface DriverDirRow {
  id: string;
  companyId: string;
  fullNameEn: string;
  fullNameAr: string;
  identityNumber: string;
  mobileNumber: string;
  assignedVehicleId: string | null;
  membershipRateSar: number;
  membershipExpiresAt: string | null;
  companyNameEn: string;
  companyCr: string;
  plateNumberEn: string | null;
  vehicleModel: string | null;
}

interface SimpleCompany {
  id: string;
  nameEn: string;
}

interface SimpleVehicle {
  id: string;
  companyId: string;
  plateNumberEn: string;
  vehicleModel: string | null;
}

export interface DriverDirectoryCardProps {
  onMutated?: () => void;
  refreshTrigger?: number;
}

export function DriverDirectoryCard({
  onMutated,
  refreshTrigger = 0,
}: DriverDirectoryCardProps) {
  const { locale } = useLanguage();
  const tr = (ur: string, en: string, ar: string) =>
    locale === 'ar-SA' ? ar : locale === 'ur-PK' ? ur : en;
  const [ftDrivers, setFtDrivers] = React.useState<DriverDirRow[]>([]);
  const [otherDrivers, setOtherDrivers] = React.useState<DriverDirRow[]>([]);
  const [companies, setCompanies] = React.useState<SimpleCompany[]>([]);
  const [vehicles, setVehicles] = React.useState<SimpleVehicle[]>([]);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const authHeaders = React.useCallback((): Record<string, string> => {
    const session = loadOfflineAuthSession();
    return session?.accessToken
      ? {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.accessToken}`,
        }
      : { 'Content-Type': 'application/json' };
  }, []);

  const loadDirectory = React.useCallback(async () => {
    const res = await fetch('/api/v1/admin/driver-memberships', {
      headers: authHeaders(),
      cache: 'no-store',
    });
    if (res.ok) {
      const json = (await res.json()) as {
        ftDrivers?: DriverDirRow[];
        otherDrivers?: DriverDirRow[];
        companies?: SimpleCompany[];
        vehicles?: SimpleVehicle[];
      };
      setFtDrivers(json.ftDrivers ?? []);
      setOtherDrivers(json.otherDrivers ?? []);
      setCompanies(json.companies ?? []);
      setVehicles(json.vehicles ?? []);
    }
  }, [authHeaders]);

  React.useEffect(() => {
    void loadDirectory();
  }, [loadDirectory, refreshTrigger]);

  const runAction = async (payload: Record<string, unknown>, id: string) => {
    setBusyId(id);
    setActionError(null);
    try {
      const res = await fetch('/api/v1/admin/driver-memberships', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setActionError(j.error ?? `Update failed (HTTP ${res.status})`);
        return;
      }
      await loadDirectory();
      onMutated?.();
    } catch {
      setActionError('Network error while updating driver');
    } finally {
      setBusyId(null);
    }
  };

  const renderDriverRow = (d: DriverDirRow, isOther: boolean) => {
    const expMs = d.membershipExpiresAt ? Date.parse(d.membershipExpiresAt) : NaN;
    const daysLeft = Number.isNaN(expMs)
      ? null
      : Math.ceil((expMs - Date.now()) / (24 * 60 * 60 * 1000));
    const isExpired = isOther && daysLeft !== null && daysLeft < 0;
    const isExpiringSoon = isOther && daysLeft !== null && daysLeft >= 0 && daysLeft <= 7;

    return (
      <div
        key={d.id}
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 p-3 ${
          isExpired
            ? 'border-red-500 bg-red-50'
            : isExpiringSoon
              ? 'border-[#F47C20] bg-[#FFF3E8]'
              : 'border-slate-200 bg-[#F8FAFC]'
        }`}
      >
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <p className="break-words text-sm font-extrabold text-[#162657]">
              {d.fullNameEn} ({d.identityNumber})
            </p>
            <span className="max-w-full truncate rounded-md bg-[#162657] px-2 py-0.5 text-[11px] font-bold text-white">
              {d.companyNameEn}
            </span>
            {isOther && (
              <span
                className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-black text-white ${
                  isExpired
                    ? 'bg-red-600'
                    : isExpiringSoon
                      ? 'bg-[#F47C20]'
                      : daysLeft !== null
                        ? 'bg-emerald-600'
                        : 'bg-slate-500'
                }`}
              >
                {isExpired
                  ? 'Expired'
                  : daysLeft !== null
                    ? `${daysLeft}d left (${d.membershipRateSar} SAR/mo)`
                    : `No Plan (${d.membershipRateSar} SAR/mo)`}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={d.companyId}
              disabled={busyId === d.id}
              onChange={(e) =>
                void runAction(
                  {
                    action: 'ASSIGN_COMPANY_VEHICLE',
                    driverId: d.id,
                    companyId: e.target.value,
                    assignedVehicleId: null,
                  },
                  d.id
                )
              }
              className="min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-[#162657]"
            >
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameEn}
                </option>
              ))}
            </select>
            <select
              value={d.assignedVehicleId ?? ''}
              disabled={busyId === d.id}
              onChange={(e) =>
                void runAction(
                  {
                    action: 'ASSIGN_COMPANY_VEHICLE',
                    driverId: d.id,
                    companyId: d.companyId,
                    assignedVehicleId: e.target.value || null,
                  },
                  d.id
                )
              }
              className="min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-[#162657]"
            >
              <option value="">{tr('کوئی گاڑی نہیں', 'No Vehicle', 'بدون مركبة')}</option>
              {vehicles
                .filter((v) => v.companyId === d.companyId)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plateNumberEn} — {v.vehicleModel || 'Fleet'}
                  </option>
                ))}
            </select>
          </div>
        </div>

        {isOther && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyId === d.id}
              onClick={() =>
                void runAction(
                  { action: 'EXTEND_MONTH', driverId: d.id, months: 1, rateSar: 50 },
                  d.id
                )
              }
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#F47C20] px-3 text-xs font-black text-white hover:bg-[#D9650F] hover:text-white disabled:opacity-60"
            >
              <CalendarPlus className="h-4 w-4" />
              <span>+1 Mo (50 SAR)</span>
            </button>
            <button
              type="button"
              disabled={busyId === d.id}
              onClick={() =>
                void runAction({ action: 'EXPIRE_NOW', driverId: d.id }, d.id)
              }
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border-2 border-red-600 bg-white px-2.5 text-xs font-black text-red-700 hover:bg-red-600 hover:text-white disabled:opacity-60"
            >
              <XCircle className="h-4 w-4" />
              <span>Expire</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="space-y-5 rounded-2xl border-2 border-[#162657]/20 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-2.5">
        <Users className="h-5 w-5 text-[#F47C20]" />
        <h2 className="text-lg font-extrabold text-[#162657]">
          {tr(
            'ڈرائیورز (ایف ٹی انٹرنیشنل بمقابلہ دیگر کمپنیاں)',
            'Drivers Directory (FT International vs. Other Companies)',
            'دليل السائقين (إف تي إنترناشونال مقابل الشركات الأخرى)'
          )}
        </h2>
      </div>
      {actionError && (
        <p role="alert" className="rounded-xl border border-red-600 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
          {actionError}
        </p>
      )}

      {/* Section 1: FT International Services Drivers */}
      <div className="space-y-2">
        <p className="text-xs font-black uppercase tracking-wider text-[#162657]">
          FT International Services ({ftDrivers.length})
        </p>
        {ftDrivers.length === 0 ? (
          <p className="text-xs font-semibold text-slate-500">No FT drivers yet.</p>
        ) : (
          <div className="space-y-2">{ftDrivers.map((d) => renderDriverRow(d, false))}</div>
        )}
      </div>

      {/* Section 2: Other Companies Drivers (50 SAR / Month Membership) */}
      <div className="space-y-2 border-t border-slate-200 pt-4">
        <p className="text-xs font-black uppercase tracking-wider text-[#F47C20]">
          Other Companies — 50 SAR / Month Membership ({otherDrivers.length})
        </p>
        {otherDrivers.length === 0 ? (
          <p className="text-xs font-semibold text-slate-500">
            No drivers assigned to other companies yet. Use the company dropdown above to assign a driver to another company.
          </p>
        ) : (
          <div className="space-y-2">{otherDrivers.map((d) => renderDriverRow(d, true))}</div>
        )}
      </div>
    </section>
  );
}
