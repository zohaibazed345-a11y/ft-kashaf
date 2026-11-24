'use client';

import * as React from 'react';
import { CheckCircle2, FileText, Search, Send, Upload, Users } from 'lucide-react';
import { useLanguage } from '@/components/providers/language-provider';
import { loadOfflineAuthSession } from '@/lib/offline/auth-session';
import { parsePassengersBulkText } from '@/components/driver/passengers-drawer';
import { UMRAH_STANDARD_CORRIDORS } from '@/lib/compliance/ksa-corridors';
import { extractPassengersFromFiles } from '@/lib/passengers/client-ocr';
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

function getAuthHeaders(): Record<string, string> {
  const session = loadOfflineAuthSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session?.accessToken) {
    headers.Authorization = `Bearer ${session.accessToken}`;
  }
  return headers;
}

const QUICK_HUB_CHIPS = [
  'Jeddah - KAIA Airport',
  'Makkah - Haram & Hotels',
  'Madinah - Prophet Mosque & Hotels',
  'Taif - Miqat Qarn Al-Manazil',
  'Riyadh',
  'Yanbu',
] as const;

export function AdminDispatchCard({
  onDispatched,
  initialDriverId,
  defaultOpen = false,
}: AdminDispatchCardProps) {
  const { isRtl } = useLanguage();
  const [open, setOpen] = React.useState(defaultOpen || Boolean(initialDriverId));
  const [drivers, setDrivers] = React.useState<DriverOption[]>([]);
  const [vehicles, setVehicles] = React.useState<VehicleOption[]>([]);
  const [company, setCompany] = React.useState<CompanyOption | null>(null);
  const [driverSearch, setDriverSearch] = React.useState('');
  const [driverId, setDriverId] = React.useState(initialDriverId ?? '');
  const [vehicleId, setVehicleId] = React.useState('');
  const [customerName, setCustomerName] = React.useState('');
  const [routeMode, setRouteMode] = React.useState<'PRESET' | 'CUSTOM'>('PRESET');
  const [selectedCorridorId, setSelectedCorridorId] = React.useState('');
  const [originCity, setOriginCity] = React.useState('Jeddah - KAIA Airport');
  const [destinationCity, setDestinationCity] = React.useState('Makkah - Haram & Hotels');
  const [tripDate, setTripDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [tripTime, setTripTime] = React.useState(() => new Date().toTimeString().slice(0, 5));
  const [notes, setNotes] = React.useState('');
  const [bulkPassengers, setBulkPassengers] = React.useState('');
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
      fetch('/api/v1/admin/drivers', { headers }).then((r) => r.json()),
      fetch('/api/v1/admin/vehicles', { headers }).then((r) => r.json()),
      fetch('/api/v1/admin/company', { headers }).then((r) => r.json()).catch(() => ({})),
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

  const parsedPassengers = React.useMemo(
    () => parsePassengersBulkText(bulkPassengers).slice(0, 45),
    [bulkPassengers]
  );

  const handleDriverChange = (id: string) => {
    setDriverId(id);
    const found = drivers.find((d) => d.id === id);
    if (found?.assignedVehicleId) {
      setVehicleId(found.assignedVehicleId);
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setError(null);
    setMessage(
      isRtl
        ? `جاري استخراج ${files.length} ملف...`
        : `Extracting ${files.length} file(s)...`
    );
    const res = await extractPassengersFromFiles(files, parsedPassengers, (s) =>
      setMessage(s)
    );
    if (res.error) {
      setError(res.error);
      setMessage(null);
      return;
    }
    if (res.passengers.length > 0) {
      const lines = res.passengers
        .map((p) => `${p.fullName}, ${p.passportNo}, ${p.nationality}, ${p.visaType}`)
        .join('\n');
      setBulkPassengers(lines);
      setMessage(
        isRtl
          ? `تم استخراج ${res.passengers.length} راكب (${res.method}).`
          : `Extracted ${res.passengers.length} passenger(s) (${res.method}).`
      );
    } else {
      setMessage(res.diagnostic ?? null);
    }
    if (res.extractedTrip.customerName && !customerName) {
      setCustomerName(res.extractedTrip.customerName);
    }
    if (res.extractedTrip.originCity) {
      setOriginCity(res.extractedTrip.originCity);
      const isPreset = UMRAH_STANDARD_CORRIDORS.some(
        (c) => c.originCity.toLowerCase() === res.extractedTrip.originCity?.toLowerCase()
      );
      if (!isPreset) setRouteMode('CUSTOM');
    }
    if (res.extractedTrip.destinationCity) {
      setDestinationCity(res.extractedTrip.destinationCity);
      const isPreset = UMRAH_STANDARD_CORRIDORS.some(
        (c) => c.destinationCity.toLowerCase() === res.extractedTrip.destinationCity?.toLowerCase()
      );
      if (!isPreset) setRouteMode('CUSTOM');
    }
    if (res.extractedTrip.tripDate) setTripDate(res.extractedTrip.tripDate);
    if (res.extractedTrip.tripTime) setTripTime(res.extractedTrip.tripTime);
    e.target.value = '';
  };

  const submitManifest = async (alsoDownloadPdf: boolean) => {
    setError(null);
    setMessage(null);

    if (!driverId || !vehicleId || !customerName.trim() || !originCity.trim() || !destinationCity.trim()) {
      setError(
        isRtl
          ? 'يرجى اختيار السائق والمركبة وإدخال اسم العميل ونقطة الانطلاق والوصول.'
          : 'Please select a Driver, Vehicle, Customer / Group Name, Origin, and Destination.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/admin/manifests', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          driverId,
          vehicleId,
          customerName: customerName.trim(),
          originCity,
          destinationCity,
          tripDate,
          tripTime,
          notes: notes.trim() || undefined,
          passengers: parsedPassengers,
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
            nameAr: 'شركة إف تي إنترناشونال للخدمات',
            nameEn: 'FT International Services',
            crNumber: '7054629014',
            tgaLicenseNumber: '-',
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
            driverCardNumber: selectedDriver.driverCardNumber ?? selectedDriver.identityNumber ?? '-',
          },
          vehicle: {
            id: selectedVehicle.id,
            plateNumberAr: selectedVehicle.plateNumberAr ?? selectedVehicle.plateNumberEn,
            plateNumberEn: selectedVehicle.plateNumberEn,
            plateType: selectedVehicle.plateType ?? 'PUBLIC_TRANSPORT',
            vehicleModel: selectedVehicle.vehicleModel ?? 'Hyundai Staria',
            operatingCardNumber:
              selectedVehicle.operatingCardNumber ?? selectedDriver.operatingCardNumber ?? '-',
            chassisNumber: selectedVehicle.chassisNumber ?? '-',
            sequenceNumber: selectedVehicle.sequenceNumber ?? '-',
          },
          route: {
            originCity,
            destinationCity,
            borderCrossing: null,
          },
          cargo: {
            descriptionAr: customerName.trim(),
            descriptionEn: customerName.trim(),
            totalWeightKg: '0',
            sealNumber: null,
          },
          trip: {
            tripDate,
            tripTime,
            customerName: customerName.trim(),
            notes: notes.trim() || null,
          },
          passengers: parsedPassengers,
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
            ? `تم إنشاء وتحميل كشف ${manifestNumber} باسم ${selectedDriver?.fullNameEn ?? ''} (${parsedPassengers.length} راكب).`
            : `Generated & downloaded Kashaf ${manifestNumber} for ${selectedDriver?.fullNameEn ?? ''} (${parsedPassengers.length} passengers).`
          : isRtl
            ? `تم إرسال الرحلة ${manifestNumber} إلى السائق (${parsedPassengers.length} راكب).`
            : `Dispatched ${manifestNumber} to driver with ${parsedPassengers.length} passengers.`
      );
      setCustomerName('');
      setBulkPassengers('');
      setNotes('');
      await onDispatched();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create Kashaf manifest');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitManifest(false);
  };

  return (
    <section className="rounded-2xl border-2 border-saudi-green bg-surface-pure p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-deep">
            {isRtl
              ? 'إرسال رحلة جديدة للسائق (مع قائمة الركاب)'
              : 'Dispatch New Umrah Trip & Bulk Passenger Upload'}
          </h2>
          <p className="text-xs font-semibold text-slate-600">
            {isRtl
              ? 'تظهر الرحلة فوراً في أعلى شاشة السائق للإصدار بضغطة واحدة.'
              : 'Appears immediately at the top of the driver phone for 1-tap dispatch.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="min-h-[48px] rounded-xl bg-saudi-green px-4 text-sm font-extrabold text-white"
        >
          {open
            ? isRtl
              ? 'إغلاق النموذج'
              : 'Close Dispatch Form'
            : isRtl
              ? '+ إرسال رحلة للسائق'
              : '+ Dispatch Trip to Driver'}
        </button>
      </div>

      {open && (
        <form onSubmit={(e) => void handleDispatch(e)} className="mt-5 space-y-4 border-t border-slate-200 pt-4">
          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {isRtl ? 'السائق (بحث بالاسم أو الإقامة)' : 'Select Driver (Search Name / Iqama)'}
              </label>
              <div className="relative mt-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={driverSearch}
                  onChange={(e) => setDriverSearch(e.target.value)}
                  placeholder={isRtl ? 'ابحث بالاسم أو رقم الإقامة...' : 'Filter driver by name or Iqama...'}
                  className="mb-1.5 min-h-[38px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs font-semibold"
                />
              </div>
              <select
                value={driverId}
                onChange={(e) => handleDriverChange(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border-2 border-slate-300 px-3 text-sm font-bold"
              >
                <option value="">{isRtl ? '-- اختر السائق --' : '-- Select Driver --'}</option>
                {filteredDrivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullNameEn} {d.identityNumber ? `(${d.identityNumber})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700">
                {isRtl ? 'المركبة / الحافلة' : 'Vehicle (Plate & Model)'}
              </label>
              <select
                value={vehicleId}
                onChange={(e) => setVehicleId(e.target.value)}
                className="mt-1 min-h-[48px] w-full rounded-xl border-2 border-slate-300 px-3 text-sm font-bold"
              >
                <option value="">{isRtl ? '-- اختر المركبة --' : '-- Select Vehicle --'}</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plateNumberEn} — {v.vehicleModel || 'Hyundai Staria'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700">
                {isRtl ? 'اسم العميل / المجموعة' : 'Customer / Umrah Group'}
              </label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Al-Rahmah Umrah Group"
                className="mt-1 min-h-[48px] w-full rounded-xl border-2 border-slate-300 px-3 text-sm font-bold"
              />
            </div>
          </div>

          {/* Preset vs Custom Route Selector */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-surface-muted/50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-700">
                {isRtl ? 'مسار الرحلة (من → إلى)' : 'Trip Route (Origin → Destination)'}
              </span>
              <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs font-extrabold">
                <button
                  type="button"
                  onClick={() => setRouteMode('PRESET')}
                  className={`rounded-md px-3 py-1 transition-colors ${
                    routeMode === 'PRESET'
                      ? 'bg-saudi-green text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {isRtl ? 'مسار جاهز' : 'Preset Route'}
                </button>
                <button
                  type="button"
                  onClick={() => setRouteMode('CUSTOM')}
                  className={`rounded-md px-3 py-1 transition-colors ${
                    routeMode === 'CUSTOM'
                      ? 'bg-saudi-green text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {isRtl ? 'مسار مخصص' : 'Custom Route'}
                </button>
              </div>
            </div>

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
                  }
                }}
                className="min-h-[48px] w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold"
              >
                <option value="">
                  {isRtl
                    ? `${originCity} → ${destinationCity} (اختر مساراً آخر...)`
                    : `${originCity} → ${destinationCity} (Select preset corridor...)`}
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
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600">
                      {isRtl ? 'نقطة الانطلاق (من)' : 'Origin City / Pickup Point (From)'}
                    </label>
                    <input
                      type="text"
                      value={originCity}
                      onChange={(e) => setOriginCity(e.target.value)}
                      placeholder={
                        isRtl
                          ? 'مثال: مطار جدة الصالة ١ أو فندق مكة'
                          : 'e.g. Jeddah Airport T-1, Makkah Hotel, Taif Miqat'
                      }
                      className="mt-1 min-h-[44px] w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600">
                      {isRtl ? 'نقطة الوصول (إلى)' : 'Destination City / Dropoff Point (To)'}
                    </label>
                    <input
                      type="text"
                      value={destinationCity}
                      onChange={(e) => setDestinationCity(e.target.value)}
                      placeholder={
                        isRtl
                          ? 'مثال: محطة قطار المدينة أو فندق الحرم'
                          : 'e.g. Madinah Train Station, Makkah Haram Hotel'
                      }
                      className="mt-1 min-h-[44px] w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold"
                    />
                  </div>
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
                        } else {
                          setDestinationCity(hub);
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
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <input
              type="date"
              value={tripDate}
              onChange={(e) => setTripDate(e.target.value)}
              className="min-h-[48px] rounded-xl border-2 border-slate-300 px-3 text-sm font-bold"
            />
            <input
              type="time"
              value={tripTime}
              onChange={(e) => setTripTime(e.target.value)}
              className="min-h-[48px] rounded-xl border-2 border-slate-300 px-3 text-sm font-bold"
            />
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={isRtl ? 'ملاحظات اختيارية' : 'Optional notes'}
              className="min-h-[48px] rounded-xl border-2 border-slate-300 px-3 text-sm font-bold"
            />
          </div>

          {/* Bulk Passenger Paste / CSV Upload */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-extrabold text-slate-700">
                <Users className="h-4 w-4 text-saudi-green" />
                <span>
                  {isRtl
                    ? `قائمة الركاب (${parsedPassengers.length} / 45) — الاسم، الجواز، الجنسية، التأشيرة`
                    : `Bulk Passengers (${parsedPassengers.length} / 45) — Full Name, Passport No, Nationality, Visa Type`}
                </span>
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-surface-muted px-3 py-1.5 text-xs font-bold text-slate-700">
                <Upload className="h-3.5 w-3.5" />
                <span>{isRtl ? 'رفع صورة / PDF / CSV' : 'Upload Image / PDF / CSV'}</span>
                <input
                  type="file"
                  multiple
                  accept="image/*,application/pdf,.csv,.txt"
                  onChange={(e) => void handleCsvUpload(e)}
                  className="hidden"
                />
              </label>
            </div>
            <textarea
              rows={4}
              value={bulkPassengers}
              onChange={(e) => setBulkPassengers(e.target.value)}
              placeholder="Ahmed Ali, AB123456, Pakistan, UMRAH&#10;Fatima Khan, CD789012, Pakistan, UMRAH"
              className="mt-1.5 w-full rounded-xl border-2 border-slate-300 p-3 text-sm font-semibold"
            />
          </div>

          {error && (
            <p className="rounded-xl border-2 border-red-600 bg-red-50 p-3 text-sm font-bold text-red-700">
              {error}
            </p>
          )}
          {message && (
            <p className="flex items-center gap-2 rounded-xl border-2 border-saudi-green bg-saudi-green-light p-3 text-sm font-bold text-saudi-green-dark">
              <CheckCircle2 className="h-5 w-5" />
              <span>{message}</span>
            </p>
          )}

          {selectedDriver && (
            <div className="flex flex-wrap gap-2 rounded-xl border border-saudi-green/30 bg-saudi-green-light/40 px-3.5 py-2.5 text-xs font-bold text-slate-700">
              <span>{selectedDriver.fullNameEn}</span>
              <span>•</span>
              <span>Iqama: {selectedDriver.identityNumber ?? '-'}</span>
              <span>•</span>
              <span>Mobile: {selectedDriver.mobileNumber ?? '-'}</span>
              {selectedVehicle && (
                <>
                  <span>•</span>
                  <span>
                    Vehicle: {selectedVehicle.plateNumberEn} ({selectedVehicle.vehicleModel ?? 'Hyundai Staria'})
                  </span>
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
                    ? `إنشاء وتحميل كشف PDF (${parsedPassengers.length} راكب)`
                    : `Create & Download Kashaf PDF (${parsedPassengers.length})`}
              </span>
            </button>

            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl border-2 border-saudi-green bg-white px-6 text-sm font-black text-saudi-green"
            >
              <Send className="h-5 w-5" />
              <span>
                {submitting
                  ? isRtl
                    ? 'جاري الإرسال...'
                    : 'Dispatching...'
                  : isRtl
                    ? `إرسال الرحلة للسائق فقط`
                    : `Dispatch Trip Only`}
              </span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
