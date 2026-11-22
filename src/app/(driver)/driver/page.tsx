'use client';

import * as React from 'react';
import {
  ArrowLeftRight,
  Bus,
  CheckCircle2,
  Download,
  FileCheck2,
  MapPin,
  Plus,
  RotateCcw,
  Send,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { DEFAULT_INSPECTION_CHECKLIST } from '@/db/schema';
import { FtPreloader } from '@/components/common/ft-preloader';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import { useAuth } from '@/components/providers/auth-provider';
import { useLanguage } from '@/components/providers/language-provider';
import { PinLoginScreen } from '@/components/driver/pin-login-screen';
import { InspectionDrawer } from '@/components/driver/inspection-drawer';
import { PassengersDrawer } from '@/components/driver/passengers-drawer';
import { useKashafPdfActions } from '@/hooks/use-kashaf-pdf-actions';
import { useOfflineStatus } from '@/hooks/use-offline-status';
import { offlineDb, type OfflineManifestRecord } from '@/lib/offline/dexie';
import { saveOfflineManifest } from '@/lib/offline/offline-store';
import { runTwoWaySync } from '@/lib/offline/sync-engine';
import { captureSingleManifestPoint } from '@/lib/telemetry/gps-tracker';
import type { KashafPdfInput } from '@/lib/pdf/kashaf-pdf';
import { generateKashafManifestNumber } from '@/lib/compliance/ksa-corridors';
import {
  createEmptyWizardDraft,
  normalizeIsoDate,
  saveActiveWizardDraft,
  type KashafWizardDraft,
  type PassengerDraftRow,
} from '@/lib/driver/wizard-draft';

const QUICK_ROUTES = [
  {
    id: 'jed-mkh',
    labelEn: 'Jeddah Airport → Makkah',
    labelUr: 'جدہ ایئرپورٹ ← مکہ مکرمہ',
    origin: 'Jeddah — KAIA Airport',
    destination: 'Makkah — Haram & Hotels',
    checkpoint: 'Al-Shumaysi Checkpoint (Makkah Entry)',
    tripType: 'AIRPORT_PICKUP' as const,
  },
  {
    id: 'mkh-med',
    labelEn: 'Makkah → Madinah',
    labelUr: 'مکہ مکرمہ ← مدینہ منورہ',
    origin: 'Makkah — Haram & Hotels',
    destination: 'Madinah — Prophet Mosque & Hotels',
    checkpoint: 'Al-Nawarriyah Checkpoint (Makkah–Madinah)',
    tripType: 'MAKKAH_MADINAH' as const,
  },
  {
    id: 'med-jed',
    labelEn: 'Madinah → Jeddah Airport',
    labelUr: 'مدینہ منورہ ← جدہ ایئرپورٹ',
    origin: 'Madinah — Prophet Mosque & Hotels',
    destination: 'Jeddah — KAIA Airport',
    checkpoint: 'Al-Hijrah Highway TGA Checkpoint',
    tripType: 'AIRPORT_DROPOFF' as const,
  },
  {
    id: 'mkh-zry',
    labelEn: 'Makkah Ziyarah',
    labelUr: 'زیارات مکہ مکرمہ',
    origin: 'Makkah — Haram & Hotels',
    destination: 'Makkah — Ziyarah Sites',
    checkpoint: '',
    tripType: 'ZIYARAH' as const,
  },
  {
    id: 'med-zry',
    labelEn: 'Madinah Ziyarah',
    labelUr: 'زیارات مدینہ منورہ',
    origin: 'Madinah — Prophet Mosque & Hotels',
    destination: 'Madinah — Ziyarah Sites (Quba / Uhud)',
    checkpoint: '',
    tripType: 'ZIYARAH' as const,
  },
] as const;

export default function DriverMinimalPage() {
  const {
    user,
    driverProfile,
    assignedVehicle,
    isAuthenticated,
    isLoading,
  } = useAuth();
  const { dir, isRtl, t } = useLanguage();
  const { isOnline } = useOfflineStatus();
  const {
    isGenerating,
    isSaving,
    isSharing,
    error: pdfError,
    generateAndSaveLocal,
    generateAndShare,
    archiveToCloud,
  } = useKashafPdfActions();

  const [mounted, setMounted] = React.useState(false);
  const [draft, setDraft] = React.useState<KashafWizardDraft>(() =>
    createEmptyWizardDraft('')
  );
  const [customerIndex, setCustomerIndex] = React.useState<number>(0);
  const [assignedTrips, setAssignedTrips] = React.useState<OfflineManifestRecord[]>([]);
  const [showCustomRoute, setShowCustomRoute] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [issuedHash, setIssuedHash] = React.useState<string | null>(null);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);

  // Initialize client-only date, time, and manifestNumber after mount (avoids SSR hydration #418)
  React.useEffect(() => {
    setMounted(true);
    const now = new Date();
    setDraft((prev) => ({
      ...prev,
      manifestNumber: prev.manifestNumber || generateKashafManifestNumber(now),
      tripDate: normalizeIsoDate(prev.tripDate) || now.toISOString().slice(0, 10),
      tripTime: prev.tripTime || now.toTimeString().slice(0, 5),
    }));
  }, []);

  // Auto-fill driver & assigned vehicle details whenever profile is loaded
  React.useEffect(() => {
    if (!isAuthenticated) return;
    setDraft((prev) => ({
      ...prev,
      driverId: driverProfile?.id ?? user?.driverId ?? prev.driverId,
      driverNameEn: driverProfile?.fullNameEn ?? prev.driverNameEn,
      driverNameAr: driverProfile?.fullNameAr ?? prev.driverNameAr,
      identityNumber: driverProfile?.identityNumber ?? prev.identityNumber,
      nationality: driverProfile?.nationality ?? prev.nationality,
      licenseNumber: driverProfile?.licenseNumber ?? prev.licenseNumber,
      driverCardNumber: driverProfile?.driverCardNumber ?? prev.driverCardNumber,
      operatingCardNumber:
        driverProfile?.operatingCardNumber ??
        assignedVehicle?.operatingCardNumber ??
        prev.operatingCardNumber,
      vehicleId: assignedVehicle?.id ?? prev.vehicleId,
      vehicleModel: assignedVehicle?.vehicleModel ?? prev.vehicleModel ?? 'Hyundai Staria',
      plateNumberEn: assignedVehicle?.plateNumberEn ?? prev.plateNumberEn,
      plateNumberAr: assignedVehicle?.plateNumberAr ?? prev.plateNumberAr,
      chassisNumber: assignedVehicle?.chassisNumber ?? prev.chassisNumber,
      sequenceNumber: assignedVehicle?.sequenceNumber ?? prev.sequenceNumber,
    }));
  }, [isAuthenticated, driverProfile, assignedVehicle, user]);

  // Pull assigned/dispatched DRAFT trips for this driver on login
  React.useEffect(() => {
    if (!isAuthenticated) return;
    const currentDriverId = driverProfile?.id ?? user?.driverId ?? '';
    const loadDispatched = async () => {
      if (isOnline) {
        await runTwoWaySync().catch(() => {});
      }
      const all = await offlineDb.manifest_store
        .orderBy('updatedAt')
        .reverse()
        .limit(10)
        .toArray();
      setAssignedTrips(
        all.filter(
          (m) =>
            m.status === 'DRAFT' &&
            (!currentDriverId || m.driverId === currentDriverId)
        )
      );
    };
    void loadDispatched();
  }, [isAuthenticated, isOnline, driverProfile, user]);

  const handleDismissAssignedTrip = async (tripId: string) => {
    await offlineDb.manifest_store.delete(tripId);
    setAssignedTrips((prev) => prev.filter((t) => t.id !== tripId));
  };

  const updateDraft = React.useCallback((patch: Partial<KashafWizardDraft>) => {
    setDraft((prev) => {
      const next = { ...prev, ...patch, updatedAt: Date.now() };
      void saveActiveWizardDraft(next);
      return next;
    });
  }, []);

  const handlePickAssignedTrip = (record: OfflineManifestRecord) => {
    const p = record.payload as Record<string, unknown>;
    const passengers = Array.isArray(p.passengers)
      ? (p.passengers as PassengerDraftRow[])
      : [];
    updateDraft({
      id: record.id,
      manifestNumber: record.manifestNumber,
      customerName: String(p.customerName ?? p.umrahGroupName ?? ''),
      umrahGroupName: String(p.umrahGroupName ?? p.customerName ?? ''),
      originCity: String(p.originCity ?? ''),
      destinationCity: String(p.destinationCity ?? ''),
      checkpointName: String(p.checkpointName ?? p.borderCrossing ?? ''),
      passengers,
      mutamerCount: String(passengers.length || p.mutamerCount || ''),
    });
    setStatusMessage(
      isRtl
        ? `سفر ${record.manifestNumber} لوڈ ہو گیا — کَشَف جاری کریں پر ٹیپ کریں۔`
        : `Loaded trip ${record.manifestNumber} — tap Generate & Send.`
    );
  };

  const effectiveCustomerName = React.useMemo(() => {
    const selected =
      customerIndex >= 0 && customerIndex < draft.passengers.length
        ? draft.passengers[customerIndex]
        : draft.passengers[0];
    return (
      selected?.fullName?.trim() ||
      draft.customerName.trim() ||
      draft.umrahGroupName.trim() ||
      'Umrah Group'
    );
  }, [customerIndex, draft.passengers, draft.customerName, draft.umrahGroupName]);

  const combinedNotes = React.useMemo(() => {
    const legs = (draft.extraRoutes ?? []).filter(
      (r) => r.origin.trim() || r.destination.trim()
    );
    const legsText =
      legs.length > 0
        ? `Additional Routes: ${legs
            .map((l) => `${l.origin.trim() || '-'} -> ${l.destination.trim() || '-'}`)
            .join(' | ')}`
        : '';
    return [draft.notes?.trim(), legsText].filter(Boolean).join(' | ') || null;
  }, [draft.notes, draft.extraRoutes]);

  const buildPdfInput = React.useCallback(
    (gpsOverride?: { latitude: number; longitude: number; recordedAt: number } | null): KashafPdfInput => {
      const gps = gpsOverride ?? draft.gpsStamp;
      const groupTitle = effectiveCustomerName;
      const paxCount = draft.passengers.length || Number(draft.mutamerCount) || 0;
      return {
        manifestNumber: draft.manifestNumber,
        status: 'ISSUED',
        issuedAt: new Date().toISOString(),
        company: {
          id: user?.companyId ?? 'ft-international',
          nameAr: t('brand.company'),
          nameEn: 'FT International Services',
          crNumber: '7054629014',
          tgaLicenseNumber: '35/00009662',
        },
        driver: {
          id: draft.driverId || user?.driverId || user?.userId || 'driver',
          fullNameAr: draft.driverNameAr || draft.driverNameEn || '-',
          fullNameEn: draft.driverNameEn || '-',
          identityType: draft.identityType,
          identityNumber: draft.identityNumber || '-',
          nationality: draft.nationality || 'Pakistan',
          licenseNumber: draft.licenseNumber || '-',
          licenseExpiryDate: '2028-12-31',
          mobileNumber: driverProfile?.mobileNumber ?? null,
          driverCardNumber: draft.driverCardNumber || null,
        },
        vehicle: {
          id: draft.vehicleId || 'vehicle',
          plateNumberAr: draft.plateNumberAr || draft.plateNumberEn || '-',
          plateNumberEn: draft.plateNumberEn || '-',
          plateType: draft.vehicleModel || 'Hyundai Staria',
          vehicleModel: draft.vehicleModel || 'Hyundai Staria',
          operatingCardNumber: draft.operatingCardNumber || null,
          chassisNumber: draft.chassisNumber || '-',
          sequenceNumber: draft.sequenceNumber || '-',
        },
        route: {
          originCity: draft.originCity,
          destinationCity: draft.destinationCity,
          borderCrossing: draft.checkpointName || draft.borderCrossing || null,
        },
        cargo: {
          descriptionAr: groupTitle,
          descriptionEn: `${groupTitle} (${paxCount} Mutamers)`,
          totalWeightKg: paxCount,
          sealNumber: draft.nusukPermitNumber || draft.operatingCardNumber || null,
        },
        trip: {
          tripDate: draft.tripDate,
          tripTime: draft.tripTime,
          customerName: groupTitle,
          notes: combinedNotes,
        },
        passengers: draft.passengers,
        inspectionChecklist:
          draft.inspectionChecklist ?? DEFAULT_INSPECTION_CHECKLIST,
        signatureDataUrl: draft.signatureDataUrl,
        gps: gps ?? null,
      };
    },
    [draft, t, user]
  );

  const handleGenerateAndSend = async () => {
    setFormError(null);
    if (!draft.originCity || !draft.destinationCity) {
      setFormError(
        isRtl ? 'براہ کرم اوپر سے روٹ منتخب کریں' : 'Please tap a Route chip above'
      );
      return;
    }

    setSubmitting(true);
    setStatusMessage(null);
    let capturedGps = draft.gpsStamp;

    try {
      // Silent background GPS capture if not yet captured
      if (!capturedGps && (draft.driverId || user?.driverId)) {
        try {
          const sample = await captureSingleManifestPoint({
            driverId: draft.driverId || user?.driverId || '',
            vehicleId: draft.vehicleId || undefined,
            manifestId: draft.id,
          });
          capturedGps = {
            latitude: sample.latitude,
            longitude: sample.longitude,
            recordedAt: sample.recordedAt,
          };
          updateDraft({ gpsStamp: capturedGps });
        } catch {
          // Proceed even without GPS lock
        }
      }

      const pdfInput = buildPdfInput(capturedGps);
      const result = await generateAndSaveLocal(pdfInput);

      if (result) {
        const now = Date.now();
        setIssuedHash(result.pdf.sha256Hash);
        updateDraft({ status: 'ISSUED', sha256Hash: result.pdf.sha256Hash });

        await saveOfflineManifest(
          {
            id: draft.id,
            manifestNumber: draft.manifestNumber,
            driverId: draft.driverId || user?.driverId || user?.userId || '',
            vehicleId: draft.vehicleId,
            status: 'ISSUED',
            syncStatus: 'PENDING_SYNC',
            payload: {
              manifestId: draft.id,
              manifestNumber: draft.manifestNumber,
              driverId: draft.driverId || user?.driverId || user?.userId || '',
              vehicleId: draft.vehicleId,
              originCity: draft.originCity,
              destinationCity: draft.destinationCity,
              borderCrossing: draft.checkpointName || null,
              checkpointName: draft.checkpointName || null,
              tripType: draft.tripType,
              tripDate: draft.tripDate,
              tripTime: draft.tripTime,
              customerName: effectiveCustomerName,
              umrahGroupName: effectiveCustomerName,
              mutamerCount:
                draft.passengers.length || Number(draft.mutamerCount) || 0,
              operatingCardNumber: draft.operatingCardNumber || null,
              driverCardNumber: draft.driverCardNumber || null,
              notes: combinedNotes,
              manifestRequest: 'REQUESTED',
              manifestStatus: 'ISSUED',
              inspectionChecklist:
                draft.inspectionChecklist ?? DEFAULT_INSPECTION_CHECKLIST,
              passengers: draft.passengers,
              status: 'ISSUED',
              sha256Hash: result.pdf.sha256Hash,
            },
            sha256Hash: result.pdf.sha256Hash,
            updatedAt: now,
            createdAt: now,
          },
          'MANIFEST_SIGN'
        );

        if (isOnline) {
          void archiveToCloud(pdfInput, {
            manifestId: draft.id,
            driverId: draft.driverId || user?.driverId || user?.userId || '',
          }).catch(() => {});
          void runTwoWaySync().catch(() => {});
        }

        setStatusMessage(
          isRtl
            ? 'عمرہ کَشَف کامیابی سے جاری، محفوظ اور کلاؤڈ سے مطابقت پذیر ہو رہا ہے!'
            : 'Umrah Manifest issued, saved offline, and syncing to cloud!'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleNewTrip = () => {
    const fresh = createEmptyWizardDraft(
      driverProfile?.id ?? user?.driverId ?? user?.userId ?? ''
    );
    setDraft({
      ...fresh,
      driverNameEn: driverProfile?.fullNameEn ?? '',
      driverNameAr: driverProfile?.fullNameAr ?? '',
      identityNumber: driverProfile?.identityNumber ?? '',
      nationality: driverProfile?.nationality ?? 'Pakistan',
      licenseNumber: driverProfile?.licenseNumber ?? '',
      driverCardNumber: driverProfile?.driverCardNumber ?? '',
      operatingCardNumber:
        driverProfile?.operatingCardNumber ??
        assignedVehicle?.operatingCardNumber ??
        '',
      vehicleId: assignedVehicle?.id ?? '',
      vehicleModel: assignedVehicle?.vehicleModel ?? 'Hyundai Staria',
      plateNumberEn: assignedVehicle?.plateNumberEn ?? '',
      plateNumberAr: assignedVehicle?.plateNumberAr ?? '',
      chassisNumber: assignedVehicle?.chassisNumber ?? '',
      sequenceNumber: assignedVehicle?.sequenceNumber ?? '',
    });
    setIssuedHash(null);
    setStatusMessage(null);
    setFormError(null);
  };

  return (
    <div dir={dir} className="min-h-screen bg-surface-muted text-slate-deep">
      {/* Minimal Clutter-Free Driver Top Bar (No Admin/Home links) */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-surface-pure/95 px-4 py-2.5 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icons/icon-192.png"
              alt="FT"
              className="h-9 w-9 rounded-xl shadow-sm"
            />
            <div className="flex items-center gap-1.5">
              <span
                className={`h-2.5 w-2.5 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-amber-500'}`}
                title={isOnline ? 'Online' : 'Offline'}
              />
              <span className="text-sm font-black text-slate-deep">FT Kashaf</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <LanguageSwitcher />
          </div>
        </div>
      </header>

      {!mounted || isLoading ? (
        <FtPreloader label={isRtl ? 'لوڈ ہو رہا ہے...' : 'Loading FT Kashaf...'} />
      ) : !isAuthenticated ? (
        <PinLoginScreen />
      ) : (
        <main className="ft-fade-up mx-auto max-w-2xl space-y-4 px-4 py-5 pb-12">
          {/* Top Auto-Filled Driver & Vehicle Banner (No Logout / No Visible GPS Bar) */}
          <section className="rounded-2xl border-2 border-saudi-green bg-surface-pure p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-saudi-green text-surface-pure">
                <Bus className="h-7 w-7" />
              </div>
              <div>
                <h1 className="text-lg font-black text-slate-deep">
                  {isRtl
                    ? draft.driverNameAr || draft.driverNameEn || user?.email
                    : draft.driverNameEn || user?.email}
                </h1>
                <p className="text-sm font-extrabold text-saudi-green-dark">
                  {draft.plateNumberEn || '6845-STA'} •{' '}
                  {draft.vehicleModel || 'Hyundai Staria'}
                </p>
              </div>
            </div>
          </section>

          {/* 1-Tap Assigned / Dispatched Trips Bar */}
          {assignedTrips.length > 0 && (
            <section className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4">
              <p className="flex items-center gap-2 text-sm font-black text-amber-900">
                <Sparkles className="h-5 w-5" />
                <span>
                  {isRtl
                    ? 'تفویض کردہ سفر (فوری لوڈ کے لیے ٹیپ کریں)'
                    : 'Assigned Trips (1-Tap to Load)'}
                </span>
              </p>
              <div className="mt-2.5 flex gap-2 overflow-x-auto pb-1">
                {assignedTrips.map((tr) => {
                  const p = tr.payload as Record<string, unknown>;
                  return (
                    <div
                      key={tr.id}
                      className="flex shrink-0 items-center gap-2 rounded-xl border-2 border-amber-500 bg-surface-pure px-3 py-2"
                    >
                      <button
                        type="button"
                        onClick={() => handlePickAssignedTrip(tr)}
                        className="min-h-[48px] text-start text-sm font-extrabold text-slate-deep"
                      >
                        <div>{String(p.customerName ?? p.umrahGroupName ?? tr.manifestNumber)}</div>
                        <div className="text-xs font-bold text-slate-500">
                          {String(p.originCity ?? '')} → {String(p.destinationCity ?? '')}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDismissAssignedTrip(tr.id)}
                        className="rounded-lg px-2 py-1 text-xs font-black text-red-600 hover:bg-red-50"
                        title={isRtl ? 'ہٹائیں' : 'Dismiss'}
                      >
                        ✕
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Journey Date & Editable Time */}
          <section className="rounded-2xl border-2 border-slate-200 bg-surface-pure p-4">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-extrabold text-slate-600">
                  {isRtl ? 'سفر کی تاریخ' : 'Journey Date'}
                </label>
                <input
                  type="date"
                  value={normalizeIsoDate(draft.tripDate)}
                  onChange={(e) => updateDraft({ tripDate: normalizeIsoDate(e.target.value) })}
                  className="mt-1 min-h-[52px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-3 text-sm font-extrabold text-slate-deep"
                />
              </div>
              <div>
                <label className="block text-xs font-extrabold text-slate-600">
                  {isRtl ? 'سفر کا وقت' : 'Journey Time'}
                </label>
                <input
                  type="time"
                  value={draft.tripTime}
                  onChange={(e) => updateDraft({ tripTime: e.target.value })}
                  className="mt-1 min-h-[52px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-3 text-sm font-extrabold text-slate-deep"
                />
              </div>
              <div className="col-span-2 flex items-end sm:col-span-1">
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    updateDraft({
                      tripDate: now.toISOString().slice(0, 10),
                      tripTime: now.toTimeString().slice(0, 5),
                    });
                  }}
                  className="min-h-[52px] w-full rounded-xl border-2 border-saudi-green bg-saudi-green-light px-3 text-sm font-black text-saudi-green-dark"
                >
                  {isRtl ? 'ابھی / Now' : 'Now / ابھی'}
                </button>
              </div>
            </div>
          </section>

          {/* Input 2: Route Quick-Tap Chips */}
          <section className="rounded-2xl border-2 border-slate-200 bg-surface-pure p-4">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-base font-extrabold text-slate-deep">
                <MapPin className="h-5 w-5 text-saudi-green" />
                <span>{isRtl ? 'عمرہ روٹ منتخب کریں' : 'Select Umrah Route'}</span>
              </label>
              <button
                type="button"
                onClick={() => setShowCustomRoute((v) => !v)}
                className="text-xs font-extrabold text-saudi-green underline"
              >
                {showCustomRoute
                  ? isRtl
                    ? 'کسٹم روٹ چھپائیں'
                    : 'Hide Custom'
                  : isRtl
                    ? 'کسٹم روٹ'
                    : 'Custom Route'}
              </button>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {QUICK_ROUTES.map((r) => {
                const active =
                  draft.originCity === r.origin &&
                  draft.destinationCity === r.destination;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() =>
                      updateDraft({
                        originCity: r.origin,
                        destinationCity: r.destination,
                        checkpointName: r.checkpoint,
                        borderCrossing: r.checkpoint,
                        tripType: r.tripType,
                      })
                    }
                    className={`min-h-[58px] rounded-xl border-2 px-4 py-2 text-start text-base font-extrabold transition-colors ${
                      active
                        ? 'border-saudi-green bg-saudi-green text-surface-pure shadow-sm'
                        : 'border-slate-300 bg-surface-muted text-slate-deep hover:border-saudi-green'
                    }`}
                  >
                    {isRtl ? r.labelUr : r.labelEn}
                  </button>
                );
              })}
            </div>

            {/* Primary Route Origin / Swap / Destination */}
            <div className="mt-3 grid grid-cols-1 items-center gap-2 sm:grid-cols-[1fr_auto_1fr]">
              <input
                type="text"
                value={draft.originCity}
                onChange={(e) => updateDraft({ originCity: e.target.value })}
                placeholder={isRtl ? 'روانگی کا مقام (پک اپ)' : 'Pick-up / Origin'}
                className="min-h-[54px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-3.5 text-sm font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  updateDraft({
                    originCity: draft.destinationCity,
                    destinationCity: draft.originCity,
                  })
                }
                className="flex min-h-[48px] min-w-[48px] items-center justify-center gap-1.5 rounded-xl border-2 border-saudi-green bg-saudi-green-light px-3 text-xs font-black text-saudi-green-dark transition-transform active:scale-95"
                title={isRtl ? 'روانگی اور منزل تبدیل کریں' : 'Swap Origin & Destination'}
                aria-label="Swap Origin and Destination"
              >
                <ArrowLeftRight className="h-5 w-5" />
                <span className="sm:hidden">{isRtl ? 'تبدیل کریں' : 'Swap'}</span>
              </button>
              <input
                type="text"
                value={draft.destinationCity}
                onChange={(e) => updateDraft({ destinationCity: e.target.value })}
                placeholder={isRtl ? 'منزل (ڈراپ آف)' : 'Drop-off / Destination'}
                className="min-h-[54px] w-full rounded-xl border-2 border-slate-300 bg-surface-pure px-3.5 text-sm font-bold text-slate-deep focus:border-saudi-green focus:outline-none"
              />
            </div>

            {/* Additional Multi-Leg Routes */}
            {(draft.extraRoutes ?? []).length > 0 && (
              <div className="mt-3 space-y-2 border-t border-slate-200 pt-3">
                {(draft.extraRoutes ?? []).map((leg, idx) => (
                  <div
                    key={`leg-${idx}`}
                    className="ft-pop-in grid grid-cols-1 items-center gap-2 rounded-xl border border-slate-200 bg-surface-muted p-2.5 sm:grid-cols-[1fr_auto_1fr_auto]"
                  >
                    <input
                      type="text"
                      value={leg.origin}
                      onChange={(e) => {
                        const next = [...(draft.extraRoutes ?? [])];
                        next[idx] = { ...leg, origin: e.target.value };
                        updateDraft({ extraRoutes: next });
                      }}
                      placeholder={isRtl ? `روانگی ${idx + 2}` : `Leg ${idx + 2} Origin`}
                      className="min-h-[48px] w-full rounded-lg border-2 border-slate-300 bg-surface-pure px-3 text-sm font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = [...(draft.extraRoutes ?? [])];
                        next[idx] = { origin: leg.destination, destination: leg.origin };
                        updateDraft({ extraRoutes: next });
                      }}
                      className="flex min-h-[44px] items-center justify-center rounded-lg border border-saudi-green bg-surface-pure px-2.5 text-saudi-green-dark"
                      aria-label="Swap route leg"
                    >
                      <ArrowLeftRight className="h-4 w-4" />
                    </button>
                    <input
                      type="text"
                      value={leg.destination}
                      onChange={(e) => {
                        const next = [...(draft.extraRoutes ?? [])];
                        next[idx] = { ...leg, destination: e.target.value };
                        updateDraft({ extraRoutes: next });
                      }}
                      placeholder={isRtl ? `منزل ${idx + 2}` : `Leg ${idx + 2} Destination`}
                      className="min-h-[48px] w-full rounded-lg border-2 border-slate-300 bg-surface-pure px-3 text-sm font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = (draft.extraRoutes ?? []).filter((_, i) => i !== idx);
                        updateDraft({ extraRoutes: next });
                      }}
                      className="flex min-h-[44px] items-center justify-center rounded-lg p-2 text-red-600 hover:bg-red-50"
                      aria-label="Remove route leg"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                const prevDest =
                  (draft.extraRoutes ?? []).length > 0
                    ? (draft.extraRoutes ?? [])[(draft.extraRoutes ?? []).length - 1]?.destination ?? ''
                    : draft.destinationCity;
                updateDraft({
                  extraRoutes: [
                    ...(draft.extraRoutes ?? []),
                    { origin: prevDest, destination: '' },
                  ],
                });
              }}
              className="mt-3 flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-saudi-green bg-saudi-green-light/30 px-4 text-sm font-extrabold text-saudi-green-dark hover:bg-saudi-green-light/60"
            >
              <Plus className="h-4 w-4" />
              <span>{isRtl ? 'مزید روٹ شامل کریں' : 'Add Another Route'}</span>
            </button>
          </section>

          {/* Passengers Summary Badge & Expandable Drawer (Select Customer + Inline Edit) */}
          <PassengersDrawer
            passengers={draft.passengers}
            customerIndex={customerIndex}
            onSelectCustomer={(idx) => {
              setCustomerIndex(idx);
              const chosen = idx >= 0 ? draft.passengers[idx]?.fullName : '';
              if (chosen) {
                updateDraft({ customerName: chosen, umrahGroupName: chosen });
              }
            }}
            onChange={(next) => {
              const safeIdx =
                next.length === 0
                  ? -1
                  : customerIndex < 0 || customerIndex >= next.length
                    ? 0
                    : customerIndex;
              setCustomerIndex(safeIdx);
              const chosenName =
                safeIdx >= 0 ? next[safeIdx]?.fullName ?? '' : '';
              updateDraft({
                passengers: next,
                mutamerCount: String(next.length),
                ...(chosenName
                  ? { customerName: chosenName, umrahGroupName: chosenName }
                  : {}),
              });
            }}
            onTripMetadataDetected={(meta) => {
              updateDraft({
                ...(meta.customerName && !draft.customerName
                  ? {
                      customerName: meta.customerName,
                      umrahGroupName: meta.customerName,
                    }
                  : {}),
                ...(meta.originCity && !draft.originCity
                  ? { originCity: meta.originCity }
                  : {}),
                ...(meta.destinationCity && !draft.destinationCity
                  ? { destinationCity: meta.destinationCity }
                  : {}),
                ...(meta.tripDate && normalizeIsoDate(meta.tripDate)
                  ? { tripDate: normalizeIsoDate(meta.tripDate) }
                  : {}),
                ...(meta.tripTime ? { tripTime: meta.tripTime } : {}),
              });
            }}
          />

          {/* 16-Point Inspection ("All OK" Default) */}
          <InspectionDrawer
            checklist={draft.inspectionChecklist ?? DEFAULT_INSPECTION_CHECKLIST}
            onChange={(next) => updateDraft({ inspectionChecklist: next })}
          />

          {formError && (
            <div
              role="alert"
              className="rounded-xl border-2 border-red-600 bg-red-50 p-4 text-base font-extrabold text-red-700"
            >
              {formError}
            </div>
          )}

          {pdfError && (
            <div
              role="alert"
              className="rounded-xl border-2 border-red-600 bg-red-50 p-4 text-base font-extrabold text-red-700"
            >
              {pdfError}
            </div>
          )}

          {/* 1 Huge Primary Action Button */}
          <button
            type="button"
            disabled={submitting || isGenerating || isSaving}
            onClick={() => void handleGenerateAndSend()}
            className="ft-press flex min-h-[72px] w-full items-center justify-center gap-3 rounded-2xl bg-saudi-green px-6 text-xl font-black text-surface-pure shadow-lg hover:opacity-95 disabled:opacity-60"
          >
            {submitting || isGenerating ? (
              <FileCheck2 className="h-7 w-7 animate-pulse" />
            ) : (
              <Send className="h-7 w-7" />
            )}
            <span>
              {submitting || isGenerating
                ? isRtl
                  ? 'کَشَف تیار ہو رہا ہے...'
                  : 'Generating Manifest...'
                : isRtl
                  ? 'کَشَف جاری اور ارسال کریں (PDF)'
                  : 'Generate & Send Manifest (PDF)'}
            </span>
          </button>

          {/* Post-Issue Success & One-Tap WhatsApp Share / View PDF */}
          {statusMessage && (
            <div className="space-y-3 rounded-2xl border-2 border-saudi-green bg-saudi-green-light p-4">
              <div className="flex items-center gap-2 text-base font-black text-saudi-green-dark">
                <CheckCircle2 className="h-6 w-6 shrink-0" />
                <span>{statusMessage}</span>
              </div>

              {issuedHash && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <button
                    type="button"
                    disabled={isSharing}
                    onClick={() => void generateAndShare(buildPdfInput())}
                    className="flex min-h-[58px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-base font-black text-white shadow-sm"
                  >
                    <Share2 className="h-5 w-5" />
                    <span>{isRtl ? 'واٹس ایپ شیئر / PDF' : 'WhatsApp Share'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void generateAndSaveLocal(buildPdfInput())}
                    className="flex min-h-[58px] items-center justify-center gap-2 rounded-xl border-2 border-saudi-green bg-surface-pure px-4 text-base font-black text-saudi-green-dark"
                  >
                    <Download className="h-5 w-5" />
                    <span>{isRtl ? 'PDF دیکھیں / محفوظ کریں' : 'View / Save PDF'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleNewTrip}
                    className="flex min-h-[58px] items-center justify-center gap-2 rounded-xl border-2 border-slate-400 bg-surface-pure px-4 text-base font-black text-slate-800"
                  >
                    <RotateCcw className="h-5 w-5" />
                    <span>{isRtl ? 'نیا سفر' : 'New Trip'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </main>
      )}
    </div>
  );
}
