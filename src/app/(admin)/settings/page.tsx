'use client';

import * as React from 'react';
import { AlertCircle, CheckCircle2, Save, Settings } from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import { RoleGate } from '@/components/auth/role-gate';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/components/providers/language-provider';
import { loadOfflineAuthSession } from '@/lib/offline/auth-session';
import { validateSaudiCrNumber } from '@/lib/compliance/ksa-plates';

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

export default function AdminSettingsPage() {
  const { dir, isRtl, t } = useLanguage();
  const [nameAr, setNameAr] = React.useState('');
  const [nameEn, setNameEn] = React.useState('');
  const [crNumber, setCrNumber] = React.useState('');
  const [tgaLicenseNumber, setTgaLicenseNumber] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [savedNotice, setSavedNotice] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    void fetch('/api/v1/admin/company', { headers: getAuthHeaders() })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as {
          company?: {
            nameAr: string;
            nameEn: string;
            crNumber: string;
            tgaLicenseNumber: string;
          };
        };
        if (data.company) {
          setNameAr(data.company.nameAr);
          setNameEn(data.company.nameEn);
          setCrNumber(data.company.crNumber);
          setTgaLicenseNumber(data.company.tgaLicenseNumber);
        }
      })
      .catch(() => {
        // Offline or unconfigured DB
      });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedNotice(false);

    if (!validateSaudiCrNumber(crNumber)) {
      setError(
        isRtl
          ? 'يجب أن يتكون السجل التجاري (سجل) من ١٠ أرقام تبدأ بـ ١ إلى ٥.'
          : 'Saudi CR (Sajil) must be 10 digits starting with 1–5.'
      );
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/v1/admin/company', {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          nameAr: nameAr.trim(),
          nameEn: nameEn.trim(),
          crNumber: crNumber.trim(),
          tgaLicenseNumber: tgaLicenseNumber.trim(),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      setSavedNotice(true);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to update company settings'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div dir={dir} className="min-h-screen bg-surface-pure text-slate-deep">
      <AppHeader portalMode="ADMIN" />

      <RoleGate allowedRoles={['ADMIN']}>
        <main className="mx-auto max-w-3xl space-y-6 px-5 py-8">
          <div className="flex items-center gap-3">
            <Settings className="h-7 w-7 text-saudi-green" />
            <div>
              <h1 className="text-2xl font-extrabold text-slate-deep">
                {t('admin.settings')}
              </h1>
              <p className="text-sm font-semibold text-slate-600">
                {t('brand.sajil')} • {t('brand.tgaCheckpoint')}
              </p>
            </div>
          </div>

          <section className="rounded-2xl border-2 border-slate-200 bg-surface-muted p-6">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-slate-deep">
                  {isRtl ? 'اسم الشركة (عربي)' : 'Company Name (Arabic)'}
                </label>
                <input
                  type="text"
                  required
                  value={nameAr}
                  onChange={(e) => setNameAr(e.target.value)}
                  className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-deep">
                  {isRtl ? 'اسم الشركة (إنجليزي)' : 'Company Name (English)'}
                </label>
                <input
                  type="text"
                  required
                  value={nameEn}
                  onChange={(e) => setNameEn(e.target.value)}
                  className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-semibold text-slate-deep focus:border-saudi-green focus:outline-none"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-sm font-bold text-slate-deep">
                    {t('brand.sajil')} (CR)
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={10}
                    value={crNumber}
                    onChange={(e) => setCrNumber(e.target.value)}
                    className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-deep">
                    {isRtl ? 'رقم ترخيص الهيئة العامة للنقل (TGA)' : 'TGA License Number'}
                  </label>
                  <input
                    type="text"
                    required
                    value={tgaLicenseNumber}
                    onChange={(e) => setTgaLicenseNumber(e.target.value)}
                    className="mt-1.5 min-h-[56px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-4 text-base font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
                  />
                </div>
              </div>

              {error && (
                <p
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border-2 border-red-600 bg-red-50 px-4 py-3 text-sm font-bold text-red-700"
                >
                  <AlertCircle className="h-5 w-5 shrink-0" />
                  <span>{error}</span>
                </p>
              )}

              {savedNotice && (
                <p className="flex items-center gap-2 rounded-xl border-2 border-saudi-green bg-saudi-green-light px-4 py-3 text-sm font-bold text-saudi-green-dark">
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                  <span>
                    {isRtl
                      ? 'تم حفظ إعدادات الشركة وترخيص الهيئة بنجاح.'
                      : 'Company & TGA settings saved successfully.'}
                  </span>
                </p>
              )}

              <Button
                type="submit"
                variant="primary"
                disabled={saving}
                className="w-full"
              >
                <Save className="h-5 w-5" />
                <span>
                  {saving
                    ? isRtl
                      ? 'جاري الحفظ...'
                      : 'Saving...'
                    : isRtl
                      ? 'حفظ الإعدادات'
                      : 'Save Settings'}
                </span>
              </Button>
            </form>
          </section>
        </main>
      </RoleGate>
    </div>
  );
}
