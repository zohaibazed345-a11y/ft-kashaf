'use client';

import * as React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileText,
  MapPin,
  Plus,
  Search,
  Send,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { useLanguage } from '@/components/providers/language-provider';
import { loadOfflineAuthSession } from '@/lib/offline/auth-session';
import {
  KSA_CHECKPOINTS,
  KSA_CITIES,
  UMRAH_STANDARD_CORRIDORS,
  resolveCheckpointsForRoute,
} from '@/lib/compliance/ksa-corridors';
import { extractPassengersFromFiles } from '@/lib/passengers/client-ocr';
import type { ExtractedPassenger } from '@/lib/passengers/extractor';
import { generateKashafPdfBlob } from '@/lib/pdf/kashaf-pdf';
import { saveKashafPdfLocally } from '@/lib/native/file-share-bridge';

interface DriverOption {
  id: string;
  fullNameEn: string;
  fullNameAr: string;
  identityType?: string;
  identityNumber?: string;
  nationality?: string;
  mobileNumber?: string;
  licenseNumber?: string;
  licenseExpiryDate?: string;
  driverCardNumber?: string | null;
  operatingCardNumber?: string | null;
  driverPin?: string | null;
  assignedVehicleId?: string | null;
}

interface VehicleOption {
  id: string;
  plateNumberEn: string;
  plateNumberAr?: string;
  plateType?: string;
  vehicleModel?: string | null;
  seatCapacity?: number;
  operatingCardNumber?: string | null;
  chassisNumber?: string;
  sequenceNumber?: string;
}

interface CompanyOption {
  id: string;
  nameAr: string;
  nameEn: string;
  crNumber: string;
  tgaLicenseNumber: string;
  logoUrl?: string | null;
  officeAddress?: string | null;
}

export interface AdminDispatchCardProps {
  onDispatched: () => Promise<void>;
  initialDriverId?: string | null;
  defaultOpen?: boolean;
}

const QUICK_HUB_CHIPS = [
  'Jeddah Airport (KAIA)',
  'Makkah Hotels',
  'Madinah Hotels',
  'Madinah Airport',
  'Jeddah City',
] as const;

function getAuthHeaders(): Record<string, string> {
  const session = loadOfflineAuthSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session?.accessToken) {
    headers.Authorization = `Bearer ${session.accessToken}`;
  }
  return headers;
}

export function AdminDispatchCard({
  onDispatched,
  initialDriverId,
  defaultOpen = false,
}: AdminDispatchCardProps) {
  const { isRtl } = useLanguage();
  const [open, setOpen] = React.useState(defaultOpen || Boolean(initialDriverId));
  const [step, setStep] = React.useState<1 | 2 | 3>(1);

  const [drivers, setDrivers] = React.useState<DriverOption[]>([]);
  const [vehicles, setVehicles] = React.useState<VehicleOption[]>([]);
  const [company, setCompany] = React.useState<CompanyOption | null>(null);
  const [driverSearch, setDriverSearch] = React.useState('');
  const [driverId, setDriverId] = React.useState(initialDriverId ?? '');
  const [vehicleId, setVehicleId] = React.useState('');

  const [routeMode, setRouteMode] = React.useState<'PRESET' | 'CUSTOM'>('PRESET');
  const [selectedCorridorId, setSelectedCorridorId] = React.useState('UMR-KAIA-MKH');
  const [originCity, setOriginCity] = React.useState('Jeddah Airport (KAIA)');
  const [destinationCity, setDestinationCity] = React.useState('Makkah Hotels');
  const [checkpointName, setCheckpointName] = React.useState(
    'Al-Shumaysi Checkpoint (Makkah Entry)'
  );
  const [tripDate, setTripDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [tripTime, setTripTime] = React.useState(() => new Date().toTimeString().slice(0, 5));
  const [customerName, setCustomerName] = React.useState('');
  const [notes, setNotes] = React.useState('');

  const [passengers, setPassengers] = React.useState<ExtractedPassenger[]>([]);
  const [extracting, setExtracting] = React.useState(false);
  const [extractProgress, setExtractProgress] = React.useState<string | null>(null);

  const [submitting, setSubmitting] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (initialDriverId) {
      setOpen(true);
      setDriverId(initialDriverId);
    }
  }, [initialDriverId]);

  React.useEffect(() => {
    if (!open) return;
    const headers = getAuthHeaders();
    void Promise.all([
      fetch('/api/v1/admin/drivers', { headers, cache: 'no-store' }).then((r) => r.json()),
      fetch('/api/v1/admin/vehicles', { headers, cache: 'no-store' }).then((r) => r.json()),
      fetch('/api/v1/admin/company', { headers, cache: 'no-store' }).then((r) => r.json()).catch(() => ({})),
    ])
      .then(([dRes, vRes, cRes]) => {
        const loadedDrivers: DriverOption[] = Array.isArray(dRes.drivers) ? dRes.drivers : [];
        const loadedVehicles: VehicleOption[] = Array.isArray(vRes.vehicles) ? vRes.vehicles : [];
        setDrivers(loadedDrivers);
        setVehicles(loadedVehicles);
        if (cRes?.company) setCompany(cRes.company as CompanyOption);
        if (initialDriverId) {
          const pre = loadedDrivers.find((d) => d.id === initialDriverId);
          if (pre?.assignedVehicleId) setVehicleId(pre.assignedVehicleId);
        }
      })
      .catch(() => {});
  }, [open, initialDriverId]);

  const filteredDrivers = React.useMemo(() => {
    const q = driverSearch.trim().toLowerCase();
    if (!q) return drivers;
    return drivers.filter(
      (d) =>
        d.fullNameEn.toLowerCase().includes(q) ||
        d.fullNameAr.toLowerCase().includes(q) ||
        (d.identityNumber ?? '').toLowerCase().includes(q) ||
        (d.mobileNumber ?? '').toLowerCase().includes(q)
    );
  }, [drivers, driverSearch]);

  const selectedDriver = React.useMemo(
    () => drivers.find((d) => d.id === driverId) ?? null,
    [drivers, driverId]
  );
  const selectedVehicle = React.useMemo(
    () => vehicles.find((v) => v.id === vehicleId) ?? null,
    [vehicles, vehicleId]
  );

  const effectiveCustomerName =
    customerName.trim() || passengers[0]?.fullName?.trim() || 'Individual / Walk-in';

  const handleDriverChange = (id: string) => {
    setDriverId(id);
    const found = drivers.find((d) => d.id === id);
    if (found?.assignedVehicleId) {
      setVehicleId(found.assignedVehicleId);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setError(null);
    setExtracting(true);
    setExtractProgress(
      isRtl ? `جاري استخراج ${files.length} ملف...` : `Extracting ${files.length} file(s)...`
    );

    try {
      const prevLen = passengers.length;
      const res = await extractPassengersFromFiles(
        files,
        passengers,
        (status) => setExtractProgress(status),
        (incremental) => setPassengers(incremental)
      );
      if (res.error) {
        setError(res.error);
      } else {
        setPassengers(res.passengers);
        const added = res.passengers.length - prevLen;
        const skippedList =
          res.unreadableFiles && res.unreadableFiles.length > 0
            ? ` (${res.unreadableFiles.slice(0, 4).join(', ')}${res.unreadableFiles.length > 4 ? '...' : ''})`
            : '';
        if (added === 0) {
          setError(
            isRtl
              ? `لم يتم إدخال أي بيانات تلقائياً لأن الملف غير واضح أو ينقصه رقم جواز مقروء${skippedList}. يرجى إعادة رفع صورة واضحة أو الإدخال يدوياً.`
              : `Scan was unclear or missing a legible passport/ID${skippedList} — nothing was auto-filled to prevent wrong data. Please re-upload a clear scan or add manually.`
          );
          setExtractProgress(null);
        } else if ((res.unverifiedCount ?? 0) > 0 || (res.unreadableFiles?.length ?? 0) > 0) {
          const skipCnt = res.unreadableFiles?.length || res.unverifiedCount || 1;
          setExtractProgress(
            isRtl
              ? `تم استخراج ${added} راكب موثق (تم تجاهل ${skipCnt} ملف غير واضح${skippedList} لمنع البيانات الخاطئة).`
              : `Extracted ${added} verified passenger(s) (${skipCnt} unclear scan(s)${skippedList} skipped to prevent wrong data).`
          );
        } else {
          setExtractProgress(
            isRtl
              ? `تم استخراج ${res.passengers.length} راكب موثق بنجاح.`
              : `Extracted ${res.passengers.length} verified passenger(s) successfully.`
          );
        }
      }
      if (res.extractedTrip.customerName && !customerName) {
        setCustomerName(res.extractedTrip.customerName);
      }
      const nextOrigin = res.extractedTrip.originCity ?? originCity;
      const nextDest = res.extractedTrip.destinationCity ?? destinationCity;
      if (res.extractedTrip.originCity || res.extractedTrip.destinationCity) {
        if (res.extractedTrip.originCity) setOriginCity(res.extractedTrip.originCity);
        if (res.extractedTrip.destinationCity) setDestinationCity(res.extractedTrip.destinationCity);
        const matchedCorridor = UMRAH_STANDARD_CORRIDORS.find(
          (c) =>
            c.originCity.toLowerCase() === nextOrigin.toLowerCase() &&
            c.destinationCity.toLowerCase() === nextDest.toLowerCase()
        );
        if (matchedCorridor) {
          setSelectedCorridorId(matchedCorridor.id);
          setRouteMode('PRESET');
        } else {
          setSelectedCorridorId('');
          setRouteMode('CUSTOM');
        }
      }
      if (res.extractedTrip.tripDate) setTripDate(res.extractedTrip.tripDate);
      if (res.extractedTrip.tripTime) setTripTime(res.extractedTrip.tripTime);
    } finally {
      setExtracting(false);
      e.target.value = '';
    }
  };

  const updatePassenger = (idx: number, field: keyof ExtractedPassenger, value: string) => {
    setPassengers((prev) =>
      prev.map((p, i) => (i === idx ? { ...p, [field]: value } : p))
    );
  };

  const addEmptyPassenger = () => {
    if (passengers.length >= 45) return;
    setPassengers((prev) => [
      ...prev,
      { fullName: '', passportNo: '-', nationality: '-', visaType: 'UMRAH' },
    ]);
  };

  const removePassenger = (idx: number) => {
    setPassengers((prev) => prev.filter((_, i) => i !== idx));
  };

  const submitManifest = async (alsoDownloadPdf: boolean) => {
    setError(null);
    setMessage(null);

    if (!driverId || !vehicleId || !originCity.trim() || !destinationCity.trim()) {
      setError(
        isRtl
          ? 'يرجى اختيار السائق والمركبة ونقطة الانطلاق والوصول.'
          : 'Please select a Driver, Vehicle, Origin, and Destination.'
      );
      return;
    }

    const cleanPassengers = passengers
      .filter((p) => p.fullName.trim().length > 0)
      .slice(0, 45)
      .map((p) => ({
        fullName: p.fullName.trim(),
        passportNo: p.passportNo.trim() || '-',
        nationality: p.nationality.trim() || '-',
        visaType: p.visaType.trim() || 'UMRAH',
      }));

    const activeCorridor = UMRAH_STANDARD_CORRIDORS.find(
      (c) =>
        c.id === selectedCorridorId ||
        (c.originCity.toLowerCase() === originCity.trim().toLowerCase() &&
          c.destinationCity.toLowerCase() === destinationCity.trim().toLowerCase())
    );
    const autoCheckpoints = resolveCheckpointsForRoute(originCity.trim(), destinationCity.trim());
    const resolvedBorderCrossing =
      checkpointName.trim() ||
      activeCorridor?.borderCrossing ||
      autoCheckpoints[0]?.nameEn ||
      null;

    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/admin/manifests', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          driverId,
          vehicleId,
          customerName: effectiveCustomerName,
          originCity: originCity.trim(),
          destinationCity: destinationCity.trim(),
          borderCrossing: resolvedBorderCrossing,
          tripType: activeCorridor?.tripType,
          tripDate,
          tripTime,
          notes: notes.trim() || undefined,
          passengers: cleanPassengers,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        manifest?: { manifestNumber: string; createdAt?: string; status?: string };
      };
      if (!res.ok) {
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      const manifestNumber = data.manifest?.manifestNumber ?? `KSH-${Date.now()}`;

      if (alsoDownloadPdf && selectedDriver && selectedVehicle) {
        const generated = await generateKashafPdfBlob({
          manifestNumber,
          status: data.manifest?.status ?? 'ISSUED',
          issuedAt: data.manifest?.createdAt ?? new Date().toISOString(),
          company: company ?? {
            id: 'company',
            nameAr: 'شركة اف تي انترناشونال سيرفيسز',
            nameEn: 'FT International Services',
            crNumber: '7054629014',
            tgaLicenseNumber: '35/00009764',
            tgaLicenseCity: 'Nufi / نفي',
          },
          driver: {
            id: selectedDriver.id,
            fullNameAr: selectedDriver.fullNameAr,
            fullNameEn: selectedDriver.fullNameEn,
            identityType: selectedDriver.identityType ?? 'IQAMA',
            identityNumber: selectedDriver.identityNumber ?? '-',
            nationality: selectedDriver.nationality ?? 'Pakistan',
            licenseNumber: selectedDriver.licenseNumber ?? '-',
            licenseExpiryDate: selectedDriver.licenseExpiryDate ?? '-',
            mobileNumber: selectedDriver.mobileNumber ?? '-',
            driverCardNumber:
              selectedDriver.driverCardNumber ?? selectedDriver.identityNumber ?? '-',
          },
          vehicle: {
            id: selectedVehicle.id,
            plateNumberAr: selectedVehicle.plateNumberAr ?? selectedVehicle.plateNumberEn,
            plateNumberEn: selectedVehicle.plateNumberEn,
            plateType: selectedVehicle.plateType ?? 'PUBLIC_TRANSPORT',
            vehicleModel: selectedVehicle.vehicleModel ?? 'Hyundai STARIA',
            operatingCardNumber:
              selectedVehicle.operatingCardNumber ?? selectedDriver.operatingCardNumber ?? '-',
            chassisNumber: selectedVehicle.chassisNumber ?? '-',
            sequenceNumber: selectedVehicle.sequenceNumber ?? '-',
          },
          route: {
            originCity: originCity.trim(),
            destinationCity: destinationCity.trim(),
            borderCrossing: resolvedBorderCrossing,
          },
          cargo: {
            descriptionAr: effectiveCustomerName,
            descriptionEn: effectiveCustomerName,
            totalWeightKg: '0',
            sealNumber: null,
          },
          trip: {
            tripDate,
            tripTime,
            customerName: effectiveCustomerName,
            notes: notes.trim() || null,
          },
          passengers: cleanPassengers,
          inspectionChecklist: null,
        });

        await saveKashafPdfLocally({
          fileName: manifestNumber,
          pdfBytes: generated.pdfBytes,
        });
      }

      setMessage(
        alsoDownloadPdf
          ? isRtl
            ? `تم إنشاء وتحميل كشف ${manifestNumber} باسم ${selectedDriver?.fullNameEn ?? ''} (${cleanPassengers.length} راكب).`
            : `Generated & downloaded Kashaf ${manifestNumber} for ${selectedDriver?.fullNameEn ?? ''} (${cleanPassengers.length} passengers).`
          : isRtl
            ? `تم إرسال الرحلة ${manifestNumber} إلى السائق (${cleanPassengers.length} راكب).`
            : `Dispatched ${manifestNumber} to driver (${cleanPassengers.length} passengers).`
      );
      setCustomerName('');
      setPassengers([]);
      setNotes('');
      setSelectedCorridorId('');
      setRouteMode('PRESET');
      setStep(1);
      await onDispatched();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create Kashaf manifest');
    } finally {
      setSubmitting(false);
    }
  };

  const steps = [
    { id: 1 as const, labelEn: '1. Driver & Route', labelAr: '١. السائق والمسار' },
    { id: 2 as const, labelEn: `2. Passengers (${passengers.length})`, labelAr: `٢. الركاب (${passengers.length})` },
    { id: 3 as const, labelEn: '3. Review & PDF', labelAr: '٣. المراجعة و PDF' },
  ];

  return (
    <section className="rounded-2xl border-2 border-saudi-green bg-surface-pure p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-extrabold text-slate-deep">
            {isRtl ? 'إنشاء كشف رحلة (معالج الكشف)' : 'Create Kashaf Manifest Wizard'}
          </h2>
          <p className="text-xs font-semibold text-slate-600">
            {isRtl
              ? 'اختر أي سائق من الأسطول، ارفع الجوازات/التأشيرات، وأصدر كشف PDF من ٤ صفحات فوراً.'
              : 'Select any fleet driver, extract passports/visas, and generate a 4-page Kashaf PDF.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="min-h-[44px] shrink-0 rounded-xl bg-saudi-green px-4 text-sm font-extrabold text-white"
        >
          {open
            ? isRtl
              ? 'إغلاق المعالج'
              : 'Close Wizard'
            : isRtl
              ? '+ إنشاء كشف جديد'
              : '+ Create Kashaf'}
        </button>
      </div>

      {open && (
        <div className="mt-5 space-y-5 border-t border-slate-200 pt-4">
          {/* 3-Step Wizard Progress Bar */}
          <div className="grid grid-cols-3 gap-2">
            {steps.map((s) => {
              const active = step === s.id;
              const done = step > s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStep(s.id)}
                  className={`flex min-h-[44px] items-center justify-center rounded-xl border-2 px-3 text-xs font-extrabold transition-colors ${
                    active
                      ? 'border-saudi-green bg-saudi-green text-white'
                      : done
                        ? 'border-saudi-green/40 bg-saudi-green-light text-saudi-green-dark'
                        : 'border-slate-200 bg-surface-muted text-slate-600 hover:border-saudi-green/50'
                  }`}
                >
                  {isRtl ? s.labelAr : s.labelEn}
                </button>
              );
            })}
          </div>

          {error && (
            <p className="rounded-xl border-2 border-red-600 bg-red-50 p-3 text-sm font-bold text-red-700">
              {error}
            </p>
          )}
          {message && (
            <p className="flex items-center gap-2 rounded-xl border-2 border-saudi-green bg-saudi-green-light p-3 text-sm font-bold text-saudi-green-dark">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <span>{message}</span>
            </p>
          )}

          {/* STEP 1: DRIVER, VEHICLE & ROUTE */}
          {step === 1 && (
            <div className="space-y-4">
              {/* Driver & Vehicle Selector Card */}
              <div className="rounded-2xl border border-slate-200 bg-surface-muted/40 p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-saudi-green-dark">
                  <UserCheck className="h-4 w-4" />
                  <span>{isRtl ? 'ملف السائق والمركبة' : 'Driver Profile & Assigned Vehicle'}</span>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <div className="min-w-0">
                    <label className="block text-xs font-bold text-slate-700">
                      {isRtl ? 'اختر السائق (بحث بالاسم أو الإقامة)' : 'Select Driver (Name / Iqama)'}
                    </label>
                    <div className="relative mt-1">
                      <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="search"
                        value={driverSearch}
                        onChange={(e) => setDriverSearch(e.target.value)}
                        placeholder={isRtl ? 'ابحث بالاسم أو رقم الإقامة...' : 'Search by name or Iqama...'}
                        className="mb-1.5 min-h-[38px] w-full rounded-lg border border-slate-300 bg-white pe-3 ps-9 text-xs font-semibold"
                      />
                    </div>
                    <select
                      value={driverId}
                      onChange={(e) => handleDriverChange(e.target.value)}
                      className="min-h-[48px] w-full min-w-0 rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold"
                    >
                      <option value="">{isRtl ? '-- اختر السائق --' : '-- Select Driver --'}</option>
                      {filteredDrivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.fullNameEn} {d.identityNumber ? `(${d.identityNumber})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="min-w-0">
                    <label className="block text-xs font-bold text-slate-700">
                      {isRtl ? 'المركبة المعينة (يمكن التبديل)' : 'Assigned Vehicle (Switchable)'}
                    </label>
                    <select
                      value={vehicleId}
                      onChange={(e) => setVehicleId(e.target.value)}
                      className="mt-1 min-h-[48px] w-full min-w-0 rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold"
                    >
                      <option value="">{isRtl ? '-- اختر المركبة --' : '-- Select Vehicle --'}</option>
                      {vehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.plateNumberEn} — {v.vehicleModel || 'Hyundai Staria'}
                          {v.seatCapacity ? ` (${v.seatCapacity} seats)` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {selectedDriver && (
                  <div className="flex flex-wrap gap-2 rounded-xl border border-saudi-green/30 bg-saudi-green-light/50 px-3 py-2 text-xs font-bold text-slate-700">
                    <span>{selectedDriver.fullNameEn}</span>
                    <span>•</span>
                    <span>Iqama: {selectedDriver.identityNumber ?? '-'}</span>
                    <span>•</span>
                    <span>Mobile: {selectedDriver.mobileNumber ?? '-'}</span>
                    {selectedVehicle && (
                      <>
                        <span>•</span>
                        <span>Plate: {selectedVehicle.plateNumberEn}</span>
                        {selectedVehicle.operatingCardNumber && (
                          <>
                            <span>•</span>
                            <span>Op Card: {selectedVehicle.operatingCardNumber}</span>
                          </>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Route Card (Preset | Custom) */}
              <div className="rounded-2xl border border-slate-200 bg-surface-muted/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-saudi-green-dark">
                    <MapPin className="h-4 w-4" />
                    <span>{isRtl ? 'مسار الرحلة (من → إلى)' : 'Trip Route (Origin → Destination)'}</span>
                  </div>
                  <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs font-extrabold">
                    <button
                      type="button"
                      onClick={() => setRouteMode('PRESET')}
                      className={`rounded-md px-3 py-1 ${
                        routeMode === 'PRESET' ? 'bg-saudi-green text-white' : 'text-slate-600'
                      }`}
                    >
                      {isRtl ? 'مسار جاهز' : 'Preset Route'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRouteMode('CUSTOM')}
                      className={`rounded-md px-3 py-1 ${
                        routeMode === 'CUSTOM' ? 'bg-saudi-green text-white' : 'text-slate-600'
                      }`}
                    >
                      {isRtl ? 'مسار مخصص' : 'Custom Route'}
                    </button>
                  </div>
                </div>

                <datalist id="admin-ksa-hubs">
                  {KSA_CITIES.map((city) => (
                    <option key={city.code} value={city.nameEn}>
                      {city.nameAr} ({city.region})
                    </option>
                  ))}
                </datalist>
                <datalist id="admin-ksa-checkpoints">
                  {KSA_CHECKPOINTS.map((cp) => (
                    <option key={cp.code} value={cp.nameEn}>
                      {cp.nameAr}
                    </option>
                  ))}
                </datalist>

                {routeMode === 'PRESET' ? (
                  <select
                    value={selectedCorridorId}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__CUSTOM__') {
                        setRouteMode('CUSTOM');
                        setSelectedCorridorId('');
                        return;
                      }
                      setSelectedCorridorId(val);
                      const c = UMRAH_STANDARD_CORRIDORS.find((x) => x.id === val);
                      if (c) {
                        setOriginCity(c.originCity);
                        setDestinationCity(c.destinationCity);
                        const resolved = resolveCheckpointsForRoute(
                          c.originCity,
                          c.destinationCity
                        );
                        setCheckpointName(
                          c.borderCrossing ?? resolved[0]?.nameEn ?? ''
                        );
                      }
                    }}
                    className="min-h-[48px] w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold"
                  >
                    <option value="">
                      {`${originCity} → ${destinationCity}`}
                    </option>
                    {UMRAH_STANDARD_CORRIDORS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.originCity} → {c.destinationCity}
                      </option>
                    ))}
                    <option value="__CUSTOM__">
                      {isRtl ? 'أخرى (إدخال موقع مخصص)...' : 'Other (Enter Custom Location)...'}
                    </option>
                  </select>
                ) : (
                  <div className="space-y-2.5">
                    <div className="grid gap-3 md:grid-cols-2">
                      <input
                        type="text"
                        list="admin-ksa-hubs"
                        value={originCity}
                        onChange={(e) => {
                          const nextOrigin = e.target.value;
                          setOriginCity(nextOrigin);
                          const resolved = resolveCheckpointsForRoute(
                            nextOrigin,
                            destinationCity
                          );
                          setCheckpointName(resolved[0]?.nameEn ?? '');
                        }}
                        placeholder={isRtl ? 'نقطة الانطلاق (من)' : 'Origin City / Pickup Point'}
                        className="min-h-[46px] w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold"
                      />
                      <input
                        type="text"
                        list="admin-ksa-hubs"
                        value={destinationCity}
                        onChange={(e) => {
                          const nextDest = e.target.value;
                          setDestinationCity(nextDest);
                          const resolved = resolveCheckpointsForRoute(
                            originCity,
                            nextDest
                          );
                          setCheckpointName(resolved[0]?.nameEn ?? '');
                        }}
                        placeholder={isRtl ? 'نقطة الوصول (إلى)' : 'Destination City / Dropoff Point'}
                        className="min-h-[46px] w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold text-slate-500">
                        {isRtl ? 'تعبئة سريعة:' : 'Quick Hubs:'}
                      </span>
                      {QUICK_HUB_CHIPS.map((hub) => (
                        <button
                          key={hub}
                          type="button"
                          onClick={() => {
                            if (!originCity.trim() || originCity === destinationCity) {
                              setOriginCity(hub);
                              setCheckpointName(
                                resolveCheckpointsForRoute(hub, destinationCity)[0]?.nameEn ?? ''
                              );
                            } else {
                              setDestinationCity(hub);
                              setCheckpointName(
                                resolveCheckpointsForRoute(originCity, hub)[0]?.nameEn ?? ''
                              );
                            }
                          }}
                          className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-700 hover:border-saudi-green hover:text-saudi-green"
                        >
                          {hub}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Auto-Detected Saudi Checkpoints & Manual Override */}
                {(() => {
                  const routeCheckpoints = resolveCheckpointsForRoute(
                    originCity,
                    destinationCity
                  );
                  return (
                    <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-700">
                          {isRtl
                            ? 'نقطة التفتيش / الميقات (تلقائي)'
                            : 'Saudi Checkpoint / Miqat (Auto-Resolved)'}
                        </span>
                        {routeCheckpoints.length > 0 && (
                          <span className="rounded-full bg-saudi-green-light px-2 py-0.5 text-[10px] font-extrabold text-saudi-green-dark">
                            {routeCheckpoints.length}{' '}
                            {isRtl ? 'نقطة على المسار' : 'along route'}
                          </span>
                        )}
                      </div>
                      {routeCheckpoints.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {routeCheckpoints.map((cp) => {
                            const active = checkpointName === cp.nameEn;
                            return (
                              <button
                                key={cp.code}
                                type="button"
                                onClick={() => setCheckpointName(cp.nameEn)}
                                className={`rounded-full border px-2.5 py-1 text-[11px] font-extrabold transition-colors ${
                                  active
                                    ? 'border-saudi-green bg-saudi-green text-white'
                                    : 'border-slate-300 bg-surface-muted text-slate-700 hover:border-saudi-green'
                                }`}
                              >
                                {isRtl ? cp.nameAr : cp.nameEn}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      <input
                        type="text"
                        list="admin-ksa-checkpoints"
                        value={checkpointName}
                        onChange={(e) => setCheckpointName(e.target.value)}
                        placeholder={
                          isRtl
                            ? 'نقطة تفتيش أو منفذ حدودي (اختياري)'
                            : 'Checkpoint / Miqat / Border (optional override)'
                        }
                        className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-surface-pure px-3 text-xs font-bold text-slate-deep"
                      />
                    </div>
                  );
                })()}

                <div className="grid gap-3 md:grid-cols-4">
                  <input
                    type="date"
                    value={tripDate}
                    onChange={(e) => setTripDate(e.target.value)}
                    className="min-h-[44px] rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold"
                  />
                  <input
                    type="time"
                    value={tripTime}
                    onChange={(e) => setTripTime(e.target.value)}
                    className="min-h-[44px] rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold"
                  />
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder={isRtl ? 'اسم العميل / المجموعة (اختياري)' : 'Customer / Group (Optional)'}
                    className="min-h-[44px] rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold"
                  />
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={isRtl ? 'ملاحظات (اختياري)' : 'Notes (Optional)'}
                    className="min-h-[44px] rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-saudi-green px-6 text-sm font-extrabold text-white"
                >
                  <span>{isRtl ? 'التالي: الركاب والاستخراج' : 'Next: Passengers & OCR'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: PASSENGERS & OCR UPLOAD */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-dashed border-saudi-green/50 bg-saudi-green-light/30 p-4">
                <div>
                  <p className="text-sm font-extrabold text-slate-deep">
                    {isRtl
                      ? 'رفع الجوازات / التأشيرات / PDF / CSV'
                      : 'Upload Passports, Visas, PDFs, or CSV/TXT'}
                  </p>
                  <p className="text-xs font-semibold text-slate-600">
                    {extractProgress ??
                      (isRtl
                        ? 'استخراج تلقائي سريع حتى ٤٥ راكب مع تصنيف نوع التأشيرة'
                        : 'Fast batch OCR up to 45 passengers with automatic 4-tier visa classification')}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl bg-saudi-green px-4 text-xs font-extrabold text-white">
                    <Upload className="h-4 w-4" />
                    <span>
                      {extracting
                        ? isRtl
                          ? 'جاري الاستخراج...'
                          : 'Extracting...'
                        : isRtl
                          ? 'اختيار ملفات'
                          : 'Select Files'}
                    </span>
                    <input
                      type="file"
                      multiple
                      accept="image/*,.heic,.heif,application/pdf,.csv,.txt"
                      onChange={(e) => void handleFileUpload(e)}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={addEmptyPassenger}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border-2 border-slate-300 bg-white px-3 text-xs font-extrabold text-slate-700"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{isRtl ? 'إضافة راكب' : 'Add Row'}</span>
                  </button>
                </div>
              </div>

              {/* Editable Passenger Cards */}
              {passengers.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-surface-muted p-6 text-center text-xs font-bold text-slate-500">
                  <Users className="mx-auto mb-2 h-6 w-6 text-slate-400" />
                  {isRtl
                    ? 'لم تتم إضافة ركاب بعد — ارفع صور الجوازات أو أضف راكباً يدوياً.'
                    : 'No passengers yet — upload passport/visa images or click Add Row.'}
                </div>
              ) : (
                <div className="max-h-[340px] space-y-2 overflow-y-auto pr-1">
                  {passengers.map((p, idx) => (
                    <div
                      key={idx}
                      className="grid gap-2 rounded-xl border border-slate-200 bg-white p-2.5 sm:grid-cols-[28px_1.5fr_1fr_1fr_1fr_36px] sm:items-center"
                    >
                      <span className="text-center text-xs font-black text-slate-400">
                        {idx + 1}
                      </span>
                      <input
                        type="text"
                        value={p.fullName}
                        onChange={(e) => updatePassenger(idx, 'fullName', e.target.value)}
                        placeholder="Full Name"
                        className="min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs font-bold"
                      />
                      <input
                        type="text"
                        value={p.passportNo}
                        onChange={(e) => updatePassenger(idx, 'passportNo', e.target.value)}
                        placeholder="Passport No"
                        className="min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs font-bold"
                      />
                      <input
                        type="text"
                        value={p.nationality}
                        onChange={(e) => updatePassenger(idx, 'nationality', e.target.value)}
                        placeholder="Nationality"
                        className="min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs font-bold"
                      />
                      <input
                        type="text"
                        value={p.visaType}
                        onChange={(e) => updatePassenger(idx, 'visaType', e.target.value)}
                        placeholder="Visa Type"
                        className="min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs font-bold"
                      />
                      <button
                        type="button"
                        onClick={() => removePassenger(idx)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-red-600 hover:bg-red-50"
                        aria-label="Remove passenger"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border-2 border-slate-300 bg-white px-4 text-xs font-extrabold text-slate-700"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>{isRtl ? 'السابق' : 'Back'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-saudi-green px-6 text-sm font-extrabold text-white"
                >
                  <span>{isRtl ? 'التالي: المراجعة وإصدار PDF' : 'Next: Review & PDF'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: REVIEW & GENERATE PDF */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="grid gap-3 rounded-2xl border border-slate-200 bg-surface-muted/50 p-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
                <div className="min-w-0">
                  <p className="font-bold text-slate-500">{isRtl ? 'السائق' : 'Driver'}</p>
                  <p className="mt-0.5 break-words font-extrabold text-slate-deep">
                    {selectedDriver?.fullNameEn ?? (isRtl ? 'غير محدد' : 'Not selected')}
                  </p>
                  <p className="break-words text-slate-600">
                    Iqama: {selectedDriver?.identityNumber ?? '-'} • {selectedDriver?.mobileNumber ?? '-'}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-slate-500">{isRtl ? 'المركبة' : 'Vehicle'}</p>
                  <p className="mt-0.5 break-words font-extrabold text-slate-deep">
                    {selectedVehicle?.plateNumberEn ?? (isRtl ? 'غير محددة' : 'Not selected')}
                  </p>
                  <p className="break-words text-slate-600">
                    {selectedVehicle?.vehicleModel ?? 'Hyundai Staria'} • Op Card:{' '}
                    {selectedVehicle?.operatingCardNumber ?? '-'}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-slate-500">{isRtl ? 'المسار والركاب' : 'Route & Passengers'}</p>
                  <p className="mt-0.5 break-words font-extrabold text-slate-deep">
                    {originCity} → {destinationCity}
                  </p>
                  <p className="break-words text-slate-600">
                    {tripDate} {tripTime} • {effectiveCustomerName} • {passengers.length} pax
                  </p>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitManifest(true)}
                  className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-saudi-green px-6 text-sm font-black text-white"
                >
                  <FileText className="h-5 w-5" />
                  <span>
                    {submitting
                      ? isRtl
                        ? 'جاري إنشاء الكشف...'
                        : 'Generating Kashaf...'
                      : isRtl
                        ? `إنشاء وتحميل كشف PDF (${passengers.length} راكب)`
                        : `Create & Download Kashaf PDF (${passengers.length})`}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitManifest(false)}
                  className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl border-2 border-saudi-green bg-white px-6 text-sm font-black text-saudi-green"
                >
                  <Send className="h-5 w-5" />
                  <span>
                    {submitting
                      ? isRtl
                        ? 'جاري الإرسال...'
                        : 'Dispatching...'
                      : isRtl
                        ? 'إرسال الرحلة للسائق فقط'
                        : 'Dispatch to Driver Only'}
                  </span>
                </button>
              </div>

              <div className="flex justify-start">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 border-slate-300 bg-white px-4 text-xs font-extrabold text-slate-700"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>{isRtl ? 'العودة للركاب' : 'Back to Passengers'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
