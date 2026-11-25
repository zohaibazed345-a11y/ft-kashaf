'use client';

import * as React from 'react';
import {
  Check,
  Pencil,
  Plus,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useLanguage } from '@/components/providers/language-provider';
import type { PassengerDraftRow } from '@/lib/driver/wizard-draft';
import {
  extractPassengersFromFiles,
  extractPassengersFromText,
} from '@/lib/passengers/client-ocr';
import type { ExtractedTripMetadata } from '@/lib/passengers/extractor';

export interface PassengersDrawerProps {
  passengers: PassengerDraftRow[];
  customerIndex?: number;
  onSelectCustomer?: (index: number) => void;
  onChange: (next: PassengerDraftRow[]) => void;
  onTripMetadataDetected?: (meta: ExtractedTripMetadata) => void;
}

export function parsePassengersBulkText(raw: string): PassengerDraftRow[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed: PassengerDraftRow[] = [];
  for (const line of lines) {
    const parts = line.split(/[,\t|]+/).map((p) => p.trim());
    if (!parts[0]) continue;
    parsed.push({
      fullName: parts[0],
      passportNo: parts[1] || '-',
      nationality: parts[2] || '-',
      visaType: parts[3] || 'UMRAH',
    });
  }
  return parsed;
}

export function PassengersDrawer({
  passengers,
  customerIndex = 0,
  onSelectCustomer,
  onChange,
  onTripMetadataDetected,
}: PassengersDrawerProps) {
  const { locale, isRtl } = useLanguage();
  const [bulkText, setBulkText] = React.useState('');
  const [fullName, setFullName] = React.useState('');
  const [passportNo, setPassportNo] = React.useState('');
  const [nationality, setNationality] = React.useState('');
  const [extracting, setExtracting] = React.useState(false);
  const [extractStatus, setExtractStatus] = React.useState<string | null>(null);
  const [extractWarning, setExtractWarning] = React.useState<string | null>(null);
  const [batchProgress, setBatchProgress] = React.useState<{ done: number; total: number } | null>(null);
  const [editingIndex, setEditingIndex] = React.useState<number | null>(null);
  const [editDraft, setEditDraft] = React.useState<PassengerDraftRow>({
    fullName: '',
    passportNo: '',
    nationality: '',
    visaType: 'UMRAH',
  });

  const startEditing = (idx: number) => {
    const target = passengers[idx];
    if (!target) return;
    setEditingIndex(idx);
    setEditDraft({ ...target });
  };

  const saveEdit = () => {
    if (editingIndex === null) return;
    const next = passengers.map((p, i) =>
      i === editingIndex
        ? {
            fullName: editDraft.fullName.trim() || p.fullName,
            passportNo: editDraft.passportNo.trim().toUpperCase() || '-',
            nationality: editDraft.nationality.trim() || '-',
            visaType: editDraft.visaType.trim().toUpperCase() || 'UMRAH',
          }
        : p
    );
    onChange(next);
    setEditingIndex(null);
  };

  // Listen for Android Share Sheet intents (WhatsApp images, PDFs, voice notes, or text)
  React.useEffect(() => {
    const processSharePayload = async (detail: {
      text?: string;
      files?: Array<{ name: string; mimeType: string; base64: string }>;
    }) => {
      if (!detail) return;

      if (Array.isArray(detail.files) && detail.files.length > 0) {
        const converted: File[] = detail.files.map((f) => {
          const bin = atob(f.base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return new File([bytes], f.name || 'shared-file', {
            type: f.mimeType || 'application/octet-stream',
          });
        });
        setExtracting(true);
        setBatchProgress({ done: 0, total: converted.length });
        setExtractStatus(
          locale === 'ar-SA'
            ? `جاري استخراج ${converted.length} ملف مشترك...`
            : locale === 'ur-PK'
              ? `${converted.length} شیئر شدہ فائلوں سے ڈیٹا نکالا جا رہا ہے...`
              : `Extracting ${converted.length} shared file(s)...`
        );
        const res = await extractPassengersFromFiles(
          converted,
          passengers,
          (m, done, total) => {
            if (typeof done === 'number' && typeof total === 'number') {
              setBatchProgress({ done, total });
              setExtractStatus(
                locale === 'ar-SA'
                  ? `تمت معالجة ${done} من ${total} ملفات...`
                  : locale === 'ur-PK'
                    ? `${total} میں سے ${done} فائلیں مکمل...`
                    : `Processed ${done} of ${total} files...`
              );
            } else {
              setExtractStatus(m);
            }
          },
          (incremental) => onChange(incremental)
        );
        setBatchProgress(null);
        setExtracting(false);
        if (res.passengers.length > 0) {
          onChange(res.passengers);
          setExtractStatus(`Extracted ${res.passengers.length} passenger(s) from WhatsApp share!`);
        } else if (res.diagnostic) {
          setExtractStatus(res.diagnostic);
        }
        if (onTripMetadataDetected && Object.keys(res.extractedTrip).length > 0) {
          onTripMetadataDetected(res.extractedTrip);
        }
      } else if (detail.text && detail.text.trim().length > 0) {
        setBulkText(detail.text.trim());
        setExtracting(true);
        setExtractStatus('Extracting shared WhatsApp text...');
        const aiRes = await extractPassengersFromText(detail.text.trim());
        setExtracting(false);
        if (aiRes.passengers.length > 0) {
          onChange([...passengers, ...aiRes.passengers].slice(0, 45));
          setExtractStatus(`Extracted ${aiRes.passengers.length} passenger(s) from shared text!`);
          setBulkText('');
        }
        if (onTripMetadataDetected && Object.keys(aiRes.extractedTrip).length > 0) {
          onTripMetadataDetected(aiRes.extractedTrip);
        }
      }
    };

    const handler = (ev: Event) => {
      const customEv = ev as CustomEvent;
      if (customEv.detail) {
        void processSharePayload(customEv.detail);
      }
    };

    window.addEventListener('ftkashaf-share-intent', handler);
    const pending = (window as unknown as { __FT_PENDING_SHARE__?: unknown })
      .__FT_PENDING_SHARE__;
    if (pending) {
      (window as unknown as { __FT_PENDING_SHARE__?: unknown }).__FT_PENDING_SHARE__ =
        undefined;
      void processSharePayload(
        pending as {
          text?: string;
          files?: Array<{ name: string; mimeType: string; base64: string }>;
        }
      );
    }

    return () => window.removeEventListener('ftkashaf-share-intent', handler);
  }, [passengers, onChange, onTripMetadataDetected]);

  const getUnverifiedScanWarning = (
    skippedCount: number,
    addedCount: number,
    unreadableFiles?: string[]
  ): string => {
    const fileListText =
      unreadableFiles && unreadableFiles.length > 0
        ? ` (${unreadableFiles.slice(0, 4).join(', ')}${unreadableFiles.length > 4 ? '...' : ''})`
        : '';

    if (addedCount === 0) {
      return locale === 'ar-SA'
        ? `لم يتم إدخال أي بيانات تلقائياً لأن الصورة/الملف غير واضح أو معتم أو ينقصه رقم جواز مقروء${fileListText}. يرجى إعادة التصوير بإضاءة وزاوية أوضح أو الإدخال يدوياً.`
        : locale === 'ur-PK'
          ? `تصویر دھندلی، اندھیری یا پاسپورٹ نمبر واضح نہ ہونے کی وجہ سے غلط ڈیٹا خودکار درج نہیں کیا گیا${fileListText}۔ براہ کرم بہتر روشنی میں دوبارہ تصویر لیں یا دستی طور پر درج کریں۔`
          : `Scan was too blurry, dark, or missing a legible passport/ID${fileListText} — nothing was auto-filled to prevent wrong data. Please retake in clear light or enter manually.`;
    }
    return locale === 'ar-SA'
      ? `تنبيه: تم تجاهل ${skippedCount} ملف(ات) غير واضحة${fileListText} لمنع إدخال بيانات خاطئة. يرجى إعادة تصوير هذه الملفات بوضوح أو إضافتها يدوياً.`
      : locale === 'ur-PK'
        ? `انتباہ: غلط ڈیٹا سے بچنے کے لیے ${skippedCount} غیر واضح تصویر/فائل${fileListText} چھوڑ دی گئی۔ براہ کرم صرف ان فائلوں کو دوبارہ صاف اسکین کریں یا دستی طور پر شامل کریں۔`
        : `Note: ${skippedCount} unclear scan(s)${fileListText} were skipped to prevent wrong data. Please retake only those photo(s) clearly or add manually.`;
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setExtracting(true);
    setExtractWarning(null);
    setExtractStatus(
      locale === 'ar-SA'
        ? `جاري فحص واستخراج ${files.length} ملف...`
        : locale === 'ur-PK'
          ? `${files.length} فائل(ز) سے ڈیٹا نکالا جا رہا ہے...`
          : `Extracting ${files.length} file(s)...`
    );
    const prevCount = passengers.length;
    setBatchProgress({ done: 0, total: files.length });
    const res = await extractPassengersFromFiles(
      files,
      passengers,
      (msg, done, total) => {
        if (typeof done === 'number' && typeof total === 'number') {
          setBatchProgress({ done, total });
          const label =
            locale === 'ar-SA'
              ? `تمت معالجة ${done} من ${total} ملفات...`
              : locale === 'ur-PK'
                ? `${total} میں سے ${done} فائلیں مکمل...`
                : `Processed ${done} of ${total} files...`;
          setExtractStatus(label);
        } else {
          setExtractStatus(msg);
        }
      },
      (incremental) => {
        onChange(incremental);
      }
    );
    setBatchProgress(null);
    setExtracting(false);
    if (res.error) {
      setExtractStatus(null);
      setExtractWarning(res.error);
      e.target.value = '';
      return;
    }
    const addedCount = res.passengers.length - prevCount;
    if (addedCount > 0) {
      onChange(res.passengers);
      setExtractStatus(
        locale === 'ar-SA'
          ? `تمت إضافة ${addedCount} راكب موثق (الإجمالي: ${res.passengers.length})`
          : locale === 'ur-PK'
            ? `${addedCount} تصدیق شدہ مسافر شامل کیے گئے (کل: ${res.passengers.length})`
            : `Added ${addedCount} verified passenger(s) (Total: ${res.passengers.length})`
      );
      if ((res.unverifiedCount ?? 0) > 0 || (res.unreadableFiles?.length ?? 0) > 0) {
        setExtractWarning(
          getUnverifiedScanWarning(
            res.unreadableFiles?.length || res.unverifiedCount || 1,
            addedCount,
            res.unreadableFiles
          )
        );
      }
      if (onTripMetadataDetected && Object.keys(res.extractedTrip).length > 0) {
        onTripMetadataDetected(res.extractedTrip);
      }
    } else {
      setExtractStatus(null);
      setExtractWarning(
        getUnverifiedScanWarning(
          res.unreadableFiles?.length || res.unverifiedCount || files.length,
          0,
          res.unreadableFiles
        )
      );
    }
    e.target.value = '';
  };

  const handleBulkImport = async () => {
    const trimmed = bulkText.trim();
    if (!trimmed) return;
    setExtracting(true);
    setExtractStatus(
      isRtl ? 'واٹس ایپ ٹیکسٹ سے ڈیٹا نکالا جا رہا ہے (AI)...' : 'Extracting WhatsApp text with Groq AI...'
    );
    const aiRes = await extractPassengersFromText(trimmed);
    setExtracting(false);

    if (aiRes.passengers.length > 0) {
      onChange([...passengers, ...aiRes.passengers].slice(0, 45));
      if (onTripMetadataDetected && Object.keys(aiRes.extractedTrip).length > 0) {
        onTripMetadataDetected(aiRes.extractedTrip);
      }
      setExtractStatus(
        isRtl
          ? `واٹس ایپ ٹیکسٹ سے ${aiRes.passengers.length} مسافر نکالے گئے!`
          : `Extracted ${aiRes.passengers.length} passenger(s) from WhatsApp text!`
      );
      setBulkText('');
      return;
    }

    const imported = parsePassengersBulkText(trimmed);
    if (imported.length > 0) {
      onChange([...passengers, ...imported].slice(0, 45));
      setExtractStatus(
        isRtl ? `${imported.length} مسافر شامل کیے گئے۔` : `Added ${imported.length} passenger(s).`
      );
      setBulkText('');
    } else {
      setExtractStatus(
        aiRes.diagnostic ??
          (isRtl ? 'ٹیکسٹ میں کوئی مسافر نہیں ملا۔' : 'No passengers detected in text.')
      );
    }
  };

  const handleAddSingle = () => {
    if (!fullName.trim()) return;
    const defaultNat =
      nationality.trim() ||
      passengers[passengers.length - 1]?.nationality ||
      'Pakistan';
    const defaultVisa =
      passengers[passengers.length - 1]?.visaType || 'UMRAH';
    onChange(
      [
        ...passengers,
        {
          fullName: fullName.trim(),
          passportNo: passportNo.trim().toUpperCase() || '-',
          nationality: defaultNat,
          visaType: defaultVisa,
        },
      ].slice(0, 45)
    );
    setFullName('');
    setPassportNo('');
    setNationality(defaultNat);
  };

  const handleRemove = (index: number) => {
    const next = passengers.filter((_, i) => i !== index);
    onChange(next);
    if (editingIndex === index) setEditingIndex(null);
    if (onSelectCustomer) {
      if (next.length === 0) {
        onSelectCustomer(-1);
      } else if (customerIndex === index) {
        onSelectCustomer(0);
      } else if (customerIndex > index) {
        onSelectCustomer(customerIndex - 1);
      }
    }
  };

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_24px_rgba(17,28,68,0.05)]">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-base font-black text-[#162657]">
          {locale === 'ar-SA'
            ? '2 · إضافة الجوازات أو التأشيرات'
            : locale === 'ur-PK'
              ? '2 · پاسپورٹ یا ویزا شامل کریں'
              : '2 · Add passports or visas'}
        </h2>
        {passengers.length > 0 && (
          <span className="rounded-full bg-[#EEF2FF] px-3 py-1 text-xs font-extrabold text-[#162657]">
            {passengers.length}{' '}
            {locale === 'ar-SA'
              ? 'راكب'
              : locale === 'ur-PK'
                ? 'مسافر'
                : passengers.length === 1
                  ? 'Passenger'
                  : 'Passengers'}
          </span>
        )}
      </div>

      {/* Direct Screenshot-Style Dashed Upload Dropzone */}
      <label className="ft-press flex cursor-pointer flex-col items-center justify-center rounded-2xl border-[1.5px] border-dashed border-slate-300 bg-[#FAFBFD] px-6 py-8 text-center transition-colors hover:border-[#F47C20] hover:bg-[#FFF9F4]">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-white text-[#162657] shadow-sm">
          <Upload className="h-5 w-5" />
        </div>
        <p className="mt-3 text-base font-extrabold text-[#162657]">
          {extracting
            ? locale === 'ar-SA'
              ? 'جاري استخراج البيانات...'
              : locale === 'ur-PK'
                ? 'ڈیٹا نکالا جا رہا ہے...'
                : 'Extracting...'
            : locale === 'ar-SA'
              ? 'رفع صور الجوازات أو ملفات التأشيرات PDF'
              : locale === 'ur-PK'
                ? 'پاسپورٹ کی تصاویر یا ویزا PDF اپ لوڈ کریں'
                : 'Upload passport photos or visa PDFs'}
        </p>
        <p className="mt-1 text-xs font-semibold text-slate-500">
          {locale === 'ar-SA'
            ? 'اضغط لاختيار الملفات — يتم قراءة الأسماء تلقائياً'
            : locale === 'ur-PK'
              ? 'فائلیں منتخب کرنے کے لیے ٹیپ کریں — نام خودکار پڑھے جائیں گے'
              : 'Tap to choose files — names are read automatically'}
        </p>
        <input
          type="file"
          multiple
          accept="image/*,.heic,.heif,application/pdf,.csv,.txt"
          disabled={extracting}
          onChange={(e) => void handleFileUpload(e)}
          className="hidden"
        />
      </label>

      {batchProgress && batchProgress.total > 1 && (
        <div className="mt-3 space-y-1">
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-[#F47C20] transition-all duration-200"
              style={{
                width: `${Math.min(100, Math.round((batchProgress.done / batchProgress.total) * 100))}%`,
              }}
            />
          </div>
        </div>
      )}
      {extractStatus && (
        <p className="mt-2.5 text-center text-xs font-extrabold text-[#162657]">
          {extractStatus}
        </p>
      )}
      {extractWarning && (
        <div
          role="alert"
          className="mt-3 rounded-2xl border-2 border-amber-500 bg-amber-50 p-3 text-xs font-extrabold text-amber-950"
        >
          {extractWarning}
        </div>
      )}

      {/* Always-visible WhatsApp Paste & Quick Single Add (zero accordions) */}
      <div className="mt-4 space-y-4 border-t border-slate-200/80 pt-4">
          {/* Quick Paste Box */}
          <div>
            <label className="block text-xs font-extrabold text-[#162657]">
              {locale === 'ar-SA'
                ? 'لصق قائمة الركاب (الاسم، الجواز، الجنسية، التأشيرة)'
                : locale === 'ur-PK'
                  ? 'مسافروں کی فہرست پیسٹ کریں (نام، پاسپورٹ، قومیت، ویزا)'
                  : 'Paste Passengers (Name, Passport, Nationality, Visa)'}
            </label>
            <textarea
              rows={3}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder="Ahmed Ali, AB123456, Pakistan, UMRAH"
              className="mt-1.5 w-full rounded-2xl border border-slate-200/80 bg-[#EEF2F7] p-3.5 text-sm font-semibold text-[#111C44] placeholder:text-slate-400 focus:border-[#F47C20] focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              disabled={extracting}
              onClick={() => void handleBulkImport()}
              className="mt-2 min-h-[56px] w-full rounded-2xl bg-[#162657] px-4 text-sm font-extrabold text-white hover:bg-[#263C83] disabled:opacity-60"
            >
              {locale === 'ar-SA'
                ? 'استخراج من رسالة واتساب (AI)'
                : locale === 'ur-PK'
                  ? 'واٹس ایپ میسج سے نکالیں (AI)'
                  : 'Extract WhatsApp Text (AI)'}
            </button>
          </div>

          {/* Quick Single Add */}
          <div className="grid gap-2 sm:grid-cols-4">
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={locale === 'ar-SA' ? 'اسم الراكب' : locale === 'ur-PK' ? 'مسافر کا نام' : 'Full Name'}
              className="min-h-[52px] min-w-0 rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-3.5 text-sm font-bold text-[#111C44] placeholder:text-slate-400 focus:border-[#F47C20] focus:bg-white focus:outline-none"
            />
            <input
              type="text"
              dir="ltr"
              value={passportNo}
              onChange={(e) => setPassportNo(e.target.value)}
              placeholder={locale === 'ar-SA' ? 'رقم الجواز' : locale === 'ur-PK' ? 'پاسپورٹ نمبر' : 'Passport No.'}
              className="min-h-[52px] min-w-0 rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-3.5 text-sm font-bold uppercase text-[#111C44] placeholder:text-slate-400 focus:border-[#F47C20] focus:bg-white focus:outline-none"
            />
            <input
              type="text"
              value={nationality}
              onChange={(e) => setNationality(e.target.value)}
              placeholder={locale === 'ar-SA' ? 'الجنسية' : locale === 'ur-PK' ? 'قومیت' : 'Nationality'}
              className="min-h-[52px] min-w-0 rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-3.5 text-sm font-bold text-[#111C44] placeholder:text-slate-400 focus:border-[#F47C20] focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              onClick={handleAddSingle}
              className="flex min-h-[56px] items-center justify-center gap-1.5 rounded-2xl bg-[#F47C20] px-3 text-sm font-extrabold text-white hover:bg-[#D9650F]"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>{locale === 'ar-SA' ? 'إضافة' : locale === 'ur-PK' ? 'شامل کریں' : 'Add'}</span>
            </button>
          </div>
      </div>

      {/* Always-visible Passenger List once passengers are added/extracted */}
      {passengers.length > 0 && (
        <div className="mt-4 space-y-2 border-t border-slate-200 pt-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-slate-600">
              {passengers.length}{' '}
              {locale === 'ar-SA'
                ? 'راكب'
                : locale === 'ur-PK'
                  ? 'مسافر'
                  : passengers.length === 1
                    ? 'Passenger'
                    : 'Passengers'}
            </span>
            <button
              type="button"
              onClick={() => onChange([])}
              className="text-xs font-extrabold text-red-600 underline"
            >
              {locale === 'ar-SA' ? 'مسح الكل' : locale === 'ur-PK' ? 'سب صاف کریں' : 'Clear All'}
            </button>
          </div>
          <ul className="max-h-72 space-y-2 overflow-y-auto">
              {passengers.map((p, idx) => {
                const cleanName = p.fullName.replace(/[\u0000-\u001F\u007F-\u009F\uFFFD]/g, '').trim();
                const cleanPassport = p.passportNo.replace(/[\u0000-\u001F\u007F-\u009F\uFFFD]/g, '').trim();
                const isCustomer = idx === customerIndex;
                const isEditing = idx === editingIndex;

                if (isEditing) {
                  return (
                    <li
                      key={`edit-${idx}`}
                      className="space-y-2 rounded-2xl border border-[#F47C20] bg-white p-3.5 text-sm shadow-sm"
                    >
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          value={editDraft.fullName}
                          onChange={(e) =>
                            setEditDraft((prev) => ({ ...prev, fullName: e.target.value }))
                          }
                          placeholder={locale === 'ar-SA' ? 'الاسم الكامل' : locale === 'ur-PK' ? 'پورا نام' : 'Full Name'}
                          className="min-h-[44px] rounded-xl border border-slate-200 bg-[#EEF2F7] px-3 text-sm font-bold text-[#162657] focus:border-[#F47C20] focus:bg-white focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editDraft.passportNo}
                          onChange={(e) =>
                            setEditDraft((prev) => ({ ...prev, passportNo: e.target.value }))
                          }
                          placeholder={locale === 'ar-SA' ? 'رقم الجواز' : locale === 'ur-PK' ? 'پاسپورٹ نمبر' : 'Passport No.'}
                          className="min-h-[44px] rounded-xl border border-slate-200 bg-[#EEF2F7] px-3 text-sm font-bold uppercase text-[#162657] focus:border-[#F47C20] focus:bg-white focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editDraft.nationality}
                          onChange={(e) =>
                            setEditDraft((prev) => ({ ...prev, nationality: e.target.value }))
                          }
                          placeholder={locale === 'ar-SA' ? 'الجنسية' : locale === 'ur-PK' ? 'قومیت' : 'Nationality'}
                          className="min-h-[44px] rounded-xl border border-slate-200 bg-[#EEF2F7] px-3 text-sm font-bold text-[#162657] focus:border-[#F47C20] focus:bg-white focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editDraft.visaType}
                          onChange={(e) =>
                            setEditDraft((prev) => ({ ...prev, visaType: e.target.value }))
                          }
                          placeholder={locale === 'ar-SA' ? 'نوع التأشيرة' : locale === 'ur-PK' ? 'ویزا کی قسم' : 'Visa Type'}
                          className="min-h-[44px] rounded-xl border border-slate-200 bg-[#EEF2F7] px-3 text-sm font-bold uppercase text-[#162657] focus:border-[#F47C20] focus:bg-white focus:outline-none"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingIndex(null)}
                          className="flex min-h-[40px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-extrabold text-[#162657] hover:bg-[#EEF2F7]"
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>{locale === 'ar-SA' ? 'إلغاء' : locale === 'ur-PK' ? 'منسوخ' : 'Cancel'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={saveEdit}
                          className="flex min-h-[40px] items-center gap-1 rounded-xl bg-[#162657] px-3.5 text-xs font-extrabold text-white hover:bg-[#263C83]"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>{locale === 'ar-SA' ? 'حفظ' : locale === 'ur-PK' ? 'محفوظ کریں' : 'Save'}</span>
                        </button>
                      </div>
                    </li>
                  );
                }

                return (
                  <li
                    key={`${cleanName}-${idx}`}
                    className={`rounded-2xl border px-3.5 py-3 text-sm ${
                      isCustomer
                        ? 'border-[#F47C20] bg-[#FFF9F4]'
                        : 'border-slate-200/80 bg-[#EEF2F7]/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="break-words font-extrabold leading-snug text-[#162657]">
                          {idx + 1}. {cleanName}
                        </p>
                        <p className="mt-0.5 break-words text-xs font-semibold text-slate-600">
                          {cleanPassport} • {p.nationality} • {p.visaType}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEditing(idx)}
                          className="flex h-10 w-10 items-center justify-center rounded-xl text-[#162657] hover:bg-white"
                          aria-label="Edit passenger"
                          title={locale === 'ar-SA' ? 'تعديل' : locale === 'ur-PK' ? 'ترمیم' : 'Edit'}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemove(idx)}
                          className="flex h-10 w-10 items-center justify-center rounded-xl text-red-600 hover:bg-red-50"
                          aria-label="Remove passenger"
                          title={locale === 'ar-SA' ? 'حذف' : locale === 'ur-PK' ? 'حذف کریں' : 'Remove'}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {onSelectCustomer && (
                      <div className="mt-2">
                        <button
                          type="button"
                          onClick={() => onSelectCustomer(idx)}
                          className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold transition-colors ${
                            isCustomer
                              ? 'bg-[#162657] text-white'
                              : 'border border-slate-200 bg-white text-[#162657] hover:border-[#F47C20] hover:text-[#D9650F]'
                          }`}
                        >
                          <Star className={`h-3.5 w-3.5 ${isCustomer ? 'fill-current text-[#F47C20]' : ''}`} />
                          <span>
                            {isCustomer
                              ? locale === 'ar-SA'
                                ? 'العميل المختار ✓'
                                : locale === 'ur-PK'
                                  ? 'بطور کسٹمر منتخب ✓'
                                  : 'Selected as Customer ✓'
                              : locale === 'ar-SA'
                                ? 'تعيين كعميل'
                                : locale === 'ur-PK'
                                  ? 'بطور کسٹمر منتخب کریں'
                                  : 'As a Customer'}
                          </span>
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
              </ul>
            </div>
          )}
    </section>
  );
}
