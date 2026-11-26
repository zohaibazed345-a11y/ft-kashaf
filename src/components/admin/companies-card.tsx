'use client';

import * as React from 'react';
import { Building2, Plus, Save, Upload } from 'lucide-react';
import { useLanguage } from '@/components/providers/language-provider';
import { loadOfflineAuthSession } from '@/lib/offline/auth-session';

interface CompanyRow {
  id: string;
  nameEn: string;
  nameAr: string;
  crNumber: string;
  tgaLicenseNumber: string;
  logoUrl: string | null;
  officeAddress: string | null;
}

export interface CompaniesCardProps {
  onMutated?: () => void;
  refreshTrigger?: number;
}

export function CompaniesCard({
  onMutated,
  refreshTrigger = 0,
}: CompaniesCardProps) {
  const { isRtl } = useLanguage();
  const [list, setList] = React.useState<CompanyRow[]>([]);
  const [showForm, setShowForm] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [nameEn, setNameEn] = React.useState('');
  const [nameAr, setNameAr] = React.useState('');
  const [crNumber, setCrNumber] = React.useState('');
  const [tgaLicenseNumber, setTgaLicenseNumber] = React.useState('');
  const [officeAddress, setOfficeAddress] = React.useState('');
  const [logoUrl, setLogoUrl] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const authHeaders = React.useCallback((): Record<string, string> => {
    const session = loadOfflineAuthSession();
    return session?.accessToken
      ? {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.accessToken}`,
        }
      : { 'Content-Type': 'application/json' };
  }, []);

  const fetchCompanies = React.useCallback(async () => {
    const res = await fetch('/api/v1/admin/companies', {
      headers: authHeaders(),
      cache: 'no-store',
    });
    if (res.ok) {
      const json = (await res.json()) as { companies?: CompanyRow[] };
      setList(json.companies ?? []);
    }
  }, [authHeaders]);

  React.useEffect(() => {
    void fetchCompanies();
  }, [fetchCompanies, refreshTrigger]);

  const handleLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const imgUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(imgUrl);
      const maxDim = 512;
      const scale = Math.max(img.width, img.height) > maxDim
        ? maxDim / Math.max(img.width, img.height)
        : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/png');
      setLogoUrl(dataUrl.length < 380000 ? dataUrl : canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => URL.revokeObjectURL(imgUrl);
    img.src = imgUrl;
  };

  const startEdit = (c: CompanyRow) => {
    setEditingId(c.id);
    setNameEn(c.nameEn);
    setNameAr(c.nameAr);
    setCrNumber(c.crNumber);
    setTgaLicenseNumber(c.tgaLicenseNumber);
    setOfficeAddress(c.officeAddress ?? '');
    setLogoUrl(c.logoUrl);
    setShowForm(true);
    setError(null);
  };

  const resetForm = () => {
    setEditingId(null);
    setNameEn('');
    setNameAr('');
    setCrNumber('');
    setTgaLicenseNumber('');
    setOfficeAddress('');
    setLogoUrl(null);
    setShowForm(false);
    setError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/admin/companies', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          ...(editingId ? { id: editingId } : {}),
          nameEn,
          nameAr,
          crNumber,
          tgaLicenseNumber,
          officeAddress: officeAddress || null,
          logoUrl,
        }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setError(j.error ?? 'Failed to save company');
      } else {
        resetForm();
        await fetchCompanies();
        onMutated?.();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border-2 border-[#162657]/20 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Building2 className="h-5 w-5 text-[#F47C20]" />
          <h2 className="text-lg font-extrabold text-[#162657]">
            {isRtl ? 'کمپنیاں اور لوگو مینجمنٹ' : 'Companies & Custom Logos'}
          </h2>
        </div>
        <button
          type="button"
          onClick={() => (showForm ? resetForm() : setShowForm(true))}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#F47C20] px-4 text-xs font-black text-white hover:bg-[#D9650F] hover:text-white"
        >
          <Plus className="h-4 w-4" />
          <span>{showForm ? (isRtl ? 'بند کریں' : 'Cancel') : (isRtl ? 'نئی کمپنی شامل کریں' : 'Add Company')}</span>
        </button>
      </div>

      {showForm && (
        <form onSubmit={(e) => void handleSave(e)} className="mt-4 grid gap-3 rounded-xl border-2 border-[#162657]/15 bg-[#F8FAFC] p-4 sm:grid-cols-2">
          <input
            required
            value={nameEn}
            onChange={(e) => setNameEn(e.target.value)}
            placeholder="Company Name (English)"
            className="min-h-[46px] rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold text-[#162657]"
          />
          <input
            required
            value={nameAr}
            onChange={(e) => setNameAr(e.target.value)}
            placeholder="اسم الشركة (عربي)"
            className="min-h-[46px] rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold text-[#162657]"
          />
          <input
            required
            value={crNumber}
            onChange={(e) => setCrNumber(e.target.value)}
            placeholder="Unified / CR No. (e.g. 7054629014)"
            className="min-h-[46px] rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold text-[#162657]"
          />
          <input
            required
            value={tgaLicenseNumber}
            onChange={(e) => setTgaLicenseNumber(e.target.value)}
            placeholder="TGA License No. (e.g. 35/00009662)"
            className="min-h-[46px] rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold text-[#162657]"
          />
          <input
            value={officeAddress}
            onChange={(e) => setOfficeAddress(e.target.value)}
            placeholder="Office Address (optional)"
            className="min-h-[46px] rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold text-[#162657] sm:col-span-2"
          />
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border-2 border-[#162657] bg-white px-4 text-xs font-extrabold text-[#162657] hover:bg-[#EEF2FF]">
              <Upload className="h-4 w-4 text-[#F47C20]" />
              <span>{isRtl ? 'کمپنی لوگو اپ لوڈ کریں' : 'Upload Company Logo (PNG/JPG)'}</span>
              <input type="file" accept="image/png,image/jpeg" onChange={handleLogoFile} className="hidden" />
            </label>
            {logoUrl && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={logoUrl} alt="Logo preview" className="h-10 w-10 rounded-lg border border-slate-300 object-contain" />
            )}
            <button
              type="submit"
              disabled={saving}
              className="ms-auto inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#162657] px-5 text-xs font-black text-white hover:bg-[#263C83] hover:text-white disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'Saving...' : isRtl ? 'محفوظ کریں' : 'Save Company'}</span>
            </button>
          </div>
          {error && <p className="text-xs font-bold text-red-600 sm:col-span-2">{error}</p>}
        </form>
      )}

      <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
        {list.map((c) => (
          <div key={c.id} className="flex min-w-0 items-center justify-between gap-3 rounded-xl border-2 border-slate-200 bg-[#F8FAFC] p-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={c.logoUrl || '/icons/icon-192.png'}
                alt={c.nameEn}
                className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-extrabold text-[#162657]">{c.nameEn}</p>
                <p className="truncate text-xs font-semibold text-slate-600">
                  CR: {c.crNumber} • TGA: {c.tgaLicenseNumber}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => startEdit(c)}
              className="shrink-0 rounded-lg border border-[#162657] bg-white px-3 py-1.5 text-xs font-extrabold text-[#162657] hover:bg-[#162657] hover:text-white"
            >
              {isRtl ? 'ترمیم' : 'Edit'}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
