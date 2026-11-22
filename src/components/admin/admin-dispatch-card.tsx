'use client';

import * as React from 'react';
import { CheckCircle2, Send, Upload, Users } from 'lucide-react';
import { useLanguage } from '@/components/providers/language-provider';
import { loadOfflineAuthSession } from '@/lib/offline/auth-session';
import { parsePassengersBulkText } from '@/components/driver/passengers-drawer';
import { UMRAH_STANDARD_CORRIDORS } from '@/lib/compliance/ksa-corridors';
import { extractPassengersFromFiles } from '@/lib/passengers/client-ocr';

interface DriverOption {
  id: string;
  fullNameEn: string;
  fullNameAr: string;
  driverPin?: string | null;
  assignedVehicleId?: string | null;
}

interface VehicleOption {
  id: string;
  plateNumberEn: string;
  vehicleModel?: string | null;
}

export interface AdminDispatchCardProps {
  onDispatched: () => Promise<void>;
}

function getAuthHeaders(): Record<string, string> {
  const session = loadOfflineAuthSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session?.accessToken) {
    headers.Authorization = `Bearer ${session.accessToken}`;
  }
  return headers;
}

export function AdminDispatchCard({ onDispatched }: AdminDispatchCardProps) {
  const { isRtl } = useLanguage();
  const [open, setOpen] = React.useState(false);
  const [drivers, setDrivers] = React.useState<DriverOption[]>([]);
  const [vehicles, setVehicles] = React.useState<VehicleOption[]>([]);
  const [driverId, setDriverId] = React.useState('');
  const [vehicleId, setVehicleId] = React.useState('');
  const [customerName, setCustomerName] = React.useState('');
  const [originCity, setOriginCity] = React.useState('Jeddah — KAIA Airport');
  const [destinationCity, setDestinationCity] = React.useState('Makkah — Haram & Hotels');
  const [tripDate, setTripDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [tripTime, setTripTime] = React.useState(() => new Date().toTimeString().slice(0, 5));
  const [notes, setNotes] = React.useState('');
  const [bulkPassengers, setBulkPassengers] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const headers = getAuthHeaders();
    void Promise.all([
      fetch('/api/v1/admin/drivers', { headers }).then((r) => r.json()),
      fetch('/api/v1/admin/vehicles', { headers }).then((r) => r.json()),
    ])
      .then(([dRes, vRes]) => {
        if (Array.isArray(dRes.drivers)) setDrivers(dRes.drivers);
        if (Array.isArray(vRes.vehicles)) setVehicles(vRes.vehicles);
      })
      .catch(() => {});
  }, [open]);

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
    if (res.extractedTrip.originCity) setOriginCity(res.extractedTrip.originCity);
    if (res.extractedTrip.destinationCity) setDestinationCity(res.extractedTrip.destinationCity);
    if (res.extractedTrip.tripDate) setTripDate(res.extractedTrip.tripDate);
    if (res.extractedTrip.tripTime) setTripTime(res.extractedTrip.tripTime);
    e.target.value = '';
  };

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);

    if (!driverId || !vehicleId || !customerName.trim()) {
      setError(
        isRtl
          ? 'يرجى اختيار السائق والمركبة وإدخال اسم العميل.'
          : 'Please select a Driver, Vehicle, and Customer / Group Name.'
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
      const data = (await res.json()) as { error?: string; manifest?: { manifestNumber: string } };
      if (!res.ok) {
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      setMessage(
        isRtl
          ? `تم إرسال الرحلة ${data.manifest?.manifestNumber ?? ''} إلى السائق (${parsedPassengers.length} راكب).`
          : `Dispatched ${data.manifest?.manifestNumber ?? ''} to driver with ${parsedPassengers.length} passengers.`
      );
      setCustomerName('');
      setBulkPassengers('');
      setNotes('');
      await onDispatched();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to dispatch trip');
    } finally {
      setSubmitting(false);
    }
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
                {isRtl ? 'السائق (PIN)' : 'Assign Driver (PIN)'}
              </label>
              <select
                value={driverId}
                onChange={(e) => handleDriverChange(e.target.value)}
                className="mt-1 min-h-[48px] w-full rounded-xl border-2 border-slate-300 px-3 text-sm font-bold"
              >
                <option value="">{isRtl ? '-- اختر السائق --' : '-- Select Driver --'}</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.driverPin ? `[PIN ${d.driverPin}] ` : ''}
                    {d.fullNameEn}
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

          <div className="grid gap-3 md:grid-cols-4">
            <select
              onChange={(e) => {
                const c = UMRAH_STANDARD_CORRIDORS.find((x) => x.id === e.target.value);
                if (c) {
                  setOriginCity(c.originCity);
                  setDestinationCity(c.destinationCity);
                }
              }}
              className="min-h-[48px] rounded-xl border-2 border-slate-300 px-3 text-sm font-bold"
            >
              <option value="">{isRtl ? 'مسار سريع...' : 'Quick Umrah Route...'}</option>
              {UMRAH_STANDARD_CORRIDORS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.originCity} → {c.destinationCity}
                </option>
              ))}
            </select>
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

          <button
            type="submit"
            disabled={submitting}
            className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-saudi-green px-6 text-base font-black text-white"
          >
            <Send className="h-5 w-5" />
            <span>
              {submitting
                ? isRtl
                  ? 'جاري الإرسال...'
                  : 'Dispatching...'
                : isRtl
                  ? `إرسال الرحلة للسائق (${parsedPassengers.length} راكب)`
                  : `Dispatch Trip to Driver (${parsedPassengers.length} Passengers)`}
            </span>
          </button>
        </form>
      )}
    </section>
  );
}
