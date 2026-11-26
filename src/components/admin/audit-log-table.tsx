'use client';

import { ShieldCheck } from 'lucide-react';
import { useLanguage } from '@/components/providers/language-provider';
import { formatKashafDateTime } from '@/lib/i18n/formatters';

export interface AuditLogRow {
  id: string;
  action: string;
  manifestNumber: string;
  ipAddress: string | null;
  geoLocation: string | null;
  timestamp: string;
}

export interface AuditLogTableProps {
  logs: AuditLogRow[];
}

export function AuditLogTable({ logs }: AuditLogTableProps) {
  const { locale, isRtl, t } = useLanguage();

  return (
    <section className="rounded-2xl border-2 border-slate-200 bg-surface-pure p-5">
      <div className="flex items-center gap-3 border-b border-slate-200 pb-3">
        <ShieldCheck className="h-6 w-6 text-saudi-green" />
        <h2 className="text-lg font-extrabold text-slate-deep">
          {t('admin.audit_logs')}
        </h2>
      </div>

      {logs.length === 0 ? (
        <p className="py-8 text-center text-sm font-semibold text-slate-500">
          {isRtl
            ? 'لا توجد سجلات تدقيق حتى الآن. ستظهر هنا العمليات الفعلية للكشوف والمزامنة.'
            : 'No audit log entries recorded yet. Live manifest and sync actions will appear here.'}
        </p>
      ) : (
        <div className="mt-4 w-full max-w-full overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-start text-sm">
            <thead>
              <tr className="border-b-2 border-slate-200 text-xs font-extrabold uppercase text-slate-500">
                <th className="whitespace-nowrap py-2.5 pe-4 text-start">
                  {isRtl ? 'الإجراء' : 'Action'}
                </th>
                <th className="whitespace-nowrap py-2.5 pe-4 text-start">
                  {isRtl ? 'رقم الكشف' : 'Manifest'}
                </th>
                <th className="whitespace-nowrap py-2.5 pe-4 text-start">
                  {isRtl ? 'الموقع / IP' : 'GPS / IP'}
                </th>
                <th className="whitespace-nowrap py-2.5 text-start">
                  {isRtl ? 'التاريخ والوقت' : 'Timestamp'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {logs.map((row) => (
                <tr key={row.id} className="hover:bg-surface-muted">
                  <td className="whitespace-nowrap py-3 pe-4">
                    <span className="inline-block rounded-md bg-saudi-green-light px-2.5 py-1 text-xs font-extrabold text-saudi-green-dark">
                      {row.action}
                    </span>
                  </td>
                  <td className="whitespace-nowrap py-3 pe-4 font-bold text-slate-deep" dir="ltr">
                    {row.manifestNumber}
                  </td>
                  <td className="max-w-[200px] truncate py-3 pe-4 text-xs font-semibold text-slate-600" dir="ltr" title={row.geoLocation ?? row.ipAddress ?? '-'}>
                    {row.geoLocation ?? row.ipAddress ?? '-'}
                  </td>
                  <td className="whitespace-nowrap py-3 text-xs font-semibold text-slate-600">
                    {formatKashafDateTime(row.timestamp, locale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
