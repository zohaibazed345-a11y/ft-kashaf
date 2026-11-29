'use client';

import * as React from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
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
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { DEFAULT_INSPECTION_CHECKLIST } from '@/db/schema';
import { getOrCreateDeviceId, loadOfflineAuthSession } from '@/lib/offline/auth-session';
import { FtPreloader } from '@/components/common/ft-preloader';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import { useAuth } from '@/components/providers/auth-provider';
import { useLanguage } from '@/components/providers/language-provider';
import { PinLoginScreen } from '@/components/driver/pin-login-screen';
import { LocationRequiredGate } from '@/components/driver/location-required-gate';
import { PassengersDrawer } from '@/components/driver/passengers-drawer';
import { useKashafPdfActions } from '@/hooks/use-kashaf-pdf-actions';
import { useOfflineStatus } from '@/hooks/use-offline-status';
import { offlineDb, type OfflineManifestRecord } from '@/lib/offline/dexie';
import { saveOfflineManifest } from '@/lib/offline/offline-store';
import { runTwoWaySync } from '@/lib/offline/sync-engine';
import { captureSingleManifestPoint } from '@/lib/telemetry/gps-tracker';
import type { KashafPdfInput } from '@/lib/pdf/kashaf-pdf';
import {
  KSA_CHECKPOINTS,
  KSA_CITIES,
  UMRAH_STANDARD_CORRIDORS,
  generateKashafManifestNumber,
  resolveCheckpointsForLegs,
  resolveCheckpointsForRoute,
} from '@/lib/compliance/ksa-corridors';
import {
  createEmptyWizardDraft,
  normalizeIsoDate,
  saveActiveWizardDraft,
  type KashafWizardDraft,
  type PassengerDraftRow,
} from '@/lib/driver/wizard-draft';

const ROUTE_LABELS_BY_ID: Record<
  string,
  { ar: string; ur: string }
> = {
  'UMR-KAIA-MKH': { ar: 'مطار جدة ← فنادق مكة', ur: 'جدہ ایئرپورٹ ← مکہ ہوٹلز' },
  'UMR-MKH-KAIA': { ar: 'فنادق مكة ← مطار جدة', ur: 'مکہ ہوٹلز ← جدہ ایئرپورٹ' },
  'UMR-MKH-MED': { ar: 'فنادق مكة ← فنادق المدينة', ur: 'مکہ ہوٹلز ← مدینہ ہوٹلز' },
  'UMR-MED-MKH': { ar: 'فنادق المدينة ← فنادق مكة', ur: 'مدینہ ہوٹلز ← مکہ ہوٹلز' },
  'UMR-MEDAPT-MED': { ar: 'مطار المدينة ← فنادق المدينة', ur: 'مدینہ ایئرپورٹ ← مدینہ ہوٹلز' },
  'UMR-MED-MEDAPT': { ar: 'فنادق المدينة ← مطار المدينة', ur: 'مدینہ ہوٹلز ← مدینہ ایئرپورٹ' },
  'UMR-KAIA-MED': { ar: 'مطار جدة ← فنادق المدينة', ur: 'جدہ ایئرپورٹ ← مدینہ ہوٹلز' },
  'UMR-MED-KAIA': { ar: 'فنادق المدينة ← مطار جدة', ur: 'مدینہ ہوٹلز ← جدہ ایئرپورٹ' },
  'UMR-JEDCTY-MKH': { ar: 'مدينة جدة ← فنادق مكة', ur: 'جدہ سٹی ← مکہ ہوٹلز' },
  'UMR-MKH-JEDCTY': { ar: 'فنادق مكة ← مدينة جدة', ur: 'مکہ ہوٹلز ← جدہ سٹی' },
  'UMR-JEDCTY-MED': { ar: 'مدينة جدة ← فنادق المدينة', ur: 'جدہ سٹی ← مدینہ ہوٹلز' },
  'UMR-MED-JEDCTY': { ar: 'فنادق المدينة ← مدينة جدة', ur: 'مدینہ ہوٹلز ← جدہ سٹی' },
};

export default function DriverMinimalPage() {
  const {
    user,
    driverProfile,
    companyProfile,
    membership,
    assignedVehicle,
    availableVehicles,
    selectVehicle,
    isAuthenticated,
    isLoading,
  } = useAuth();
  const { locale, dir, isRtl, t } = useLanguage();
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
  const [submitting, setSubmitting] = React.useState(false);
  const [issuedHash, setIssuedHash] = React.useState<string | null>(null);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [locationBlocked, setLocationBlocked] = React.useState<boolean>(false);
  const [expiryDismissed, setExpiryDismissed] = React.useState<boolean>(false);

  // Continuous real-time GPS heartbeat + instant Location-Off detection
  React.useEffect(() => {
    const activeDriverId = driverProfile?.id ?? user?.driverId ?? '';
    if (!isAuthenticated || !activeDriverId) return;

    let cancelled = false;
    let watchId: string | number | null = null;
    let lastSentMs = 0;

    const sendPing = async (payload: Record<string, unknown>) => {
      const session = loadOfflineAuthSession();
      if (!session?.accessToken) return;
      try {
        await fetch('/api/v1/tracking/ping', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.accessToken}`,
          },
          body: JSON.stringify({
            driverId: activeDriverId,
            driverSessionId: session.driverSessionId ?? undefined,
            deviceId: getOrCreateDeviceId(),
            vehicleId: assignedVehicle?.id ?? undefined,
            recordedAt: Date.now(),
            ...payload,
          }),
        });
      } catch {
        // Ignore transient network errors
      }
    };

    const reportLocationOff = (reason: 'LOCATION_OFF' | 'PERMISSION_REVOKED') => {
      if (cancelled) return;
      setLocationBlocked(true);
      void sendPing({ gpsEnabled: false, gpsErrorReason: reason });
    };

    const handleCoords = (
      latitude: number,
      longitude: number,
      speed?: number | null,
      heading?: number | null,
      accuracy?: number | null
    ) => {
      if (cancelled) return;
      setLocationBlocked(false);
      const now = Date.now();
      if (now - lastSentMs < 5000) return;
      lastSentMs = now;
      void sendPing({
        gpsEnabled: true,
        latitude,
        longitude,
        ...(typeof speed === 'number' && speed >= 0 ? { speedKmh: speed * 3.6 } : {}),
        ...(typeof heading === 'number' && heading >= 0 ? { heading } : {}),
        ...(typeof accuracy === 'number' && accuracy >= 0 ? { accuracy } : {}),
      });
    };

    const pollOnce = async () => {
      try {
        if (Capacitor.isNativePlatform()) {
          let pos;
          try {
            pos = await Geolocation.getCurrentPosition({
              enableHighAccuracy: true,
              timeout: 12000,
              maximumAge: 30000,
            });
          } catch {
            pos = await Geolocation.getCurrentPosition({
              enableHighAccuracy: false,
              timeout: 10000,
              maximumAge: 60000,
            });
          }
          handleCoords(
            pos.coords.latitude,
            pos.coords.longitude,
            pos.coords.speed,
            pos.coords.heading,
            pos.coords.accuracy
          );
        } else if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
          navigator.geolocation.getCurrentPosition(
            (pos) =>
              handleCoords(
                pos.coords.latitude,
                pos.coords.longitude,
                pos.coords.speed,
                pos.coords.heading,
                pos.coords.accuracy
              ),
            (err) => {
              if (err.code === 1) {
                reportLocationOff('PERMISSION_REVOKED');
              } else {
                // Balanced network-accuracy fallback before reporting GPS off; ignore slow satellite timeouts (code 3)
                navigator.geolocation.getCurrentPosition(
                  (fbPos) =>
                    handleCoords(
                      fbPos.coords.latitude,
                      fbPos.coords.longitude,
                      fbPos.coords.speed,
                      fbPos.coords.heading,
                      fbPos.coords.accuracy
                    ),
                  (fbErr) => {
                    if (fbErr.code === 1) reportLocationOff('PERMISSION_REVOKED');
                  },
                  { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
                );
              }
            },
            { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
          );
        }
      } catch {
        // Transient native GPS fix timeout — LocationRequiredGate handles genuine hardware GPS_DISABLED
      }
    };

    // Start native Android Foreground Location Service so tracking survives app minimize / swipe-close
    if (Capacitor.isNativePlatform()) {
      const session = loadOfflineAuthSession();
      const ftPlugin = (
        Capacitor as unknown as {
          Plugins?: {
            FtLocationService?: {
              startTracking: (cfg: Record<string, string>) => Promise<void>;
              stopTracking: () => Promise<void>;
            };
          };
        }
      ).Plugins?.FtLocationService;
      if (ftPlugin && session?.driverSessionId) {
        void ftPlugin
          .startTracking({
            apiBaseUrl: window.location.origin,
            driverId: activeDriverId,
            driverSessionId: session.driverSessionId,
            deviceId: getOrCreateDeviceId(),
            vehicleId: assignedVehicle?.id ?? '',
            authToken: session.refreshToken ?? session.accessToken ?? '',
          })
          .catch(() => {});
      }
    }

    // Start live watch + fast 8.5-second periodic heartbeat fallback
    if (Capacitor.isNativePlatform()) {
      void Geolocation.watchPosition(
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 },
        (pos, err) => {
          if (err || !pos) {
            return;
          }
          handleCoords(
            pos.coords.latitude,
            pos.coords.longitude,
            pos.coords.speed,
            pos.coords.heading,
            pos.coords.accuracy
          );
        }
      ).then((id) => {
        watchId = id;
      });
    } else if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      watchId = navigator.geolocation.watchPosition(
        (pos) =>
          handleCoords(
            pos.coords.latitude,
            pos.coords.longitude,
            pos.coords.speed,
            pos.coords.heading,
            pos.coords.accuracy
          ),
        (err) => {
          if (err.code === 1) reportLocationOff('PERMISSION_REVOKED');
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 }
      );
    }

    const heartbeatTimer = window.setInterval(() => {
      void pollOnce();
    }, 8500);

    const onResume = () => {
      if (document.visibilityState === 'visible') {
        void pollOnce();
      }
    };
    document.addEventListener('visibilitychange', onResume);

    void pollOnce();

    return () => {
      cancelled = true;
      window.clearInterval(heartbeatTimer);
      document.removeEventListener('visibilitychange', onResume);
      if (watchId !== null) {
        if (Capacitor.isNativePlatform() && typeof watchId === 'string') {
          void Geolocation.clearWatch({ id: watchId });
        } else if (typeof watchId === 'number' && 'geolocation' in navigator) {
          navigator.geolocation.clearWatch(watchId);
        }
      }
    };
  }, [isAuthenticated, driverProfile?.id, user?.driverId, assignedVehicle?.id]);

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
        assignedVehicle?.operatingCardNumber ??
        driverProfile?.operatingCardNumber ??
        prev.operatingCardNumber,
      vehicleId: assignedVehicle?.id ?? prev.vehicleId,
      vehicleModel: assignedVehicle?.vehicleModel ?? prev.vehicleModel ?? 'Hyundai STARIA',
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
          id: companyProfile?.id ?? user?.companyId ?? 'ft-international',
          nameAr: companyProfile?.nameAr ?? 'شركة اف تي انترناشونال سيرفيسز',
          nameEn: companyProfile?.nameEn ?? 'FT International Services',
          crNumber: companyProfile?.crNumber ?? '7054629014',
          tgaLicenseNumber: companyProfile?.tgaLicenseNumber ?? '35/00009764',
          tgaLicenseCity: companyProfile?.tgaLicenseCity ?? 'Nufi / نفي',
          tgaLicenseIssueDate: companyProfile?.tgaLicenseIssueDate ?? '2026-11-05',
          tgaLicenseExpiryDate: companyProfile?.tgaLicenseExpiryDate ?? '2029-11-05',
          logoUrl: companyProfile?.logoUrl ?? null,
          officeAddress: companyProfile?.officeAddress ?? null,
        },
        driver: {
          id: draft.driverId || user?.driverId || user?.userId || 'driver',
          fullNameAr: draft.driverNameAr || draft.driverNameEn || '-',
          fullNameEn: draft.driverNameEn || '-',
          identityType: draft.identityType,
          identityNumber: draft.identityNumber || '-',
          nationality: draft.nationality || 'Pakistan',
          licenseNumber: draft.licenseNumber || '-',
          licenseExpiryDate: '-',
          mobileNumber: driverProfile?.mobileNumber ?? null,
          driverCardNumber: draft.driverCardNumber || null,
        },
        vehicle: {
          id: draft.vehicleId || 'vehicle',
          plateNumberAr: draft.plateNumberAr || draft.plateNumberEn || '-',
          plateNumberEn: draft.plateNumberEn || '-',
          plateType: draft.vehicleModel || 'PUBLIC_TRANSPORT',
          vehicleModel: draft.vehicleModel || assignedVehicle?.vehicleModel || 'Hyundai STARIA',
          modelYear: assignedVehicle?.modelYear ?? null,
          vehicleColor: assignedVehicle?.vehicleColor ?? null,
          operatingCardNumber:
            draft.operatingCardNumber || assignedVehicle?.operatingCardNumber || null,
          operatingCardIssueDate: assignedVehicle?.operatingCardIssueDate ?? null,
          operatingCardExpiryDate: assignedVehicle?.operatingCardExpiryDate ?? null,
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
    [draft, t, user, effectiveCustomerName, combinedNotes, companyProfile, driverProfile]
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
    <div dir={dir} className="ft-safe-area min-h-screen overflow-x-hidden bg-[#F5F7FB] text-[#162657]">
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
        <LocationRequiredGate
          driverId={driverProfile?.id ?? user?.driverId ?? ''}
          vehicleId={assignedVehicle?.id ?? null}
          externalBlocked={locationBlocked}
          onUnlocked={() => setLocationBlocked(false)}
        >
        <main className="ft-fade-up mx-auto max-w-2xl space-y-4 px-4 py-5 pb-12">
          {/* 1-Week Pre-Expiry Warning Popup on Every App Open (Other Companies: 50 SAR/mo) */}
          {membership?.showExpiryWarning && !expiryDismissed && (
            <div className="ft-pop-in rounded-2xl border-2 border-[#F47C20] bg-[#FFF3E8] p-4 shadow-md">
              <p className="text-sm font-black text-[#162657]">
                {locale === 'ar-SA'
                  ? `تنبيه انتهاء العضوية: متبقي ${membership.daysRemaining} أيام`
                  : locale === 'ur-PK'
                    ? `ممبرشپ ختم ہونے کا انتباہ: ${membership.daysRemaining} دن باقی`
                    : `Membership Expiring Soon: ${membership.daysRemaining} day(s) left`}
              </p>
              <p className="mt-1 text-xs font-bold text-slate-700">
                {locale === 'ar-SA'
                  ? `ستنتهي عضويتك الشهرية (${membership.rateSar} ريال) قريباً. يرجى التجديد لدى الإدارة حتى لا يتوقف حسابك.`
                  : locale === 'ur-PK'
                    ? `آپ کی ماہانہ ممبرشپ (${membership.rateSar} ریال) جلد ختم ہو جائے گی۔ رسائی برقرار رکھنے کے لیے ایڈمن سے تجدید کروائیں۔`
                    : `Your ${membership.rateSar} SAR/month membership expires soon. Please renew with Admin so your access does not end.`}
              </p>
              <button
                type="button"
                onClick={() => setExpiryDismissed(true)}
                className="mt-3 rounded-xl bg-[#F47C20] px-4 py-2 text-xs font-black text-white hover:bg-[#D9650F] hover:text-white"
              >
                {locale === 'ar-SA' ? 'حسناً' : locale === 'ur-PK' ? 'سمجھ گیا' : 'OK, Got It'}
              </button>
            </div>
          )}
          {/* Top Auto-Filled Driver & Vehicle Banner + Switch Vehicle Selector */}
          <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-[0_8px_24px_rgba(17,28,68,0.05)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#162657] text-white shadow-sm">
                  <Bus className="h-6 w-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <h1 className="truncate text-base font-black text-[#162657]">
                    {isRtl
                      ? draft.driverNameAr || draft.driverNameEn || user?.email
                      : draft.driverNameEn || user?.email}
                  </h1>
                  <p className="truncate text-xs font-extrabold text-[#F47C20]" dir="ltr">
                    {draft.plateNumberEn || '-'} •{' '}
                    {draft.vehicleModel || '-'}
                  </p>
                </div>
              </div>

              {availableVehicles.length > 1 && (
                <div className="w-full sm:w-auto">
                  <label className="block text-[11px] font-extrabold text-slate-500">
                    {locale === 'ar-SA'
                      ? 'تغيير المركبة'
                      : locale === 'ur-PK'
                        ? 'گاڑی بدلیں'
                        : 'Switch Vehicle'}
                  </label>
                  <select
                    value={assignedVehicle?.id ?? ''}
                    onChange={(e) => selectVehicle(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-3 text-xs font-extrabold text-[#162657] focus:border-[#F47C20] focus:bg-white focus:outline-none"
                  >
                    {availableVehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plateNumberEn} — {v.vehicleModel || v.vehicleType}
                      </option>
                    ))}
                  </select>
                </div>
              )}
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

          {/* Section 1 · Trip details (Screenshot Layout) */}
          <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_24px_rgba(17,28,68,0.05)]">
            <div className="mb-3.5 flex items-center justify-between gap-2">
              <h2 className="text-base font-black text-[#162657]">
                {locale === 'ar-SA'
                  ? '1 · تفاصيل الرحلة'
                  : locale === 'ur-PK'
                    ? '1 · سفر کی تفصیلات'
                    : '1 · Trip details'}
              </h2>
              <span className="text-xs font-bold text-slate-400">
                {locale === 'ar-SA'
                  ? 'مسار بلمسة واحدة'
                  : locale === 'ur-PK'
                    ? '1-ٹیپ روٹ'
                    : '1-tap route'}
              </span>
            </div>

            {/* Exact 12 Preset Routes Selector + Scrollable Pills */}
            <div className="mb-3">
              <select
                value={
                  UMRAH_STANDARD_CORRIDORS.find(
                    (c) =>
                      c.originCity === draft.originCity &&
                      c.destinationCity === draft.destinationCity
                  )?.id ?? ''
                }
                onChange={(e) => {
                  const chosen = UMRAH_STANDARD_CORRIDORS.find(
                    (c) => c.id === e.target.value
                  );
                  if (chosen) {
                    updateDraft({
                      originCity: chosen.originCity,
                      destinationCity: chosen.destinationCity,
                      checkpointName: chosen.borderCrossing ?? '',
                      borderCrossing: chosen.borderCrossing ?? '',
                      tripType: (chosen.tripType as KashafWizardDraft['tripType']) ?? 'AIRPORT_PICKUP',
                    });
                  }
                }}
                className="min-h-[50px] w-full rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-3.5 text-xs font-extrabold text-[#162657] focus:border-[#F47C20] focus:bg-white focus:outline-none"
              >
                <option value="">
                  {locale === 'ar-SA'
                    ? '-- اختر المسار الجاهز (١٢ مساراً) --'
                    : locale === 'ur-PK'
                      ? '-- تیار روٹ منتخب کریں (12 روٹس) --'
                      : '-- Select Preset Route (12 Routes) --'}
                </option>
                {UMRAH_STANDARD_CORRIDORS.map((c) => {
                  const loc = ROUTE_LABELS_BY_ID[c.id];
                  const label =
                    locale === 'ar-SA' && loc
                      ? loc.ar
                      : locale === 'ur-PK' && loc
                        ? loc.ur
                        : `${c.originCity} to ${c.destinationCity}`;
                  return (
                    <option key={c.id} value={c.id}>
                      {label}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
              {UMRAH_STANDARD_CORRIDORS.map((r) => {
                const active =
                  draft.originCity === r.originCity &&
                  draft.destinationCity === r.destinationCity;
                const loc = ROUTE_LABELS_BY_ID[r.id];
                const chipLabel =
                  locale === 'ar-SA' && loc
                    ? loc.ar
                    : locale === 'ur-PK' && loc
                      ? loc.ur
                      : `${r.originCity} → ${r.destinationCity}`;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() =>
                      updateDraft({
                        originCity: r.originCity,
                        destinationCity: r.destinationCity,
                        checkpointName: r.borderCrossing ?? '',
                        borderCrossing: r.borderCrossing ?? '',
                        tripType: (r.tripType as KashafWizardDraft['tripType']) ?? 'AIRPORT_PICKUP',
                      })
                    }
                    className={`min-h-[40px] shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-xs font-extrabold transition-colors ${
                      active
                        ? 'bg-[#111C44] text-white shadow-sm'
                        : 'border border-slate-200 bg-white text-[#111C44] hover:bg-[#EEF2F7]'
                    }`}
                  >
                    {chipLabel}
                  </button>
                );
              })}
            </div>

            {/* Datalists for all KSA cities/hubs and authentic Saudi checkpoints */}
            <datalist id="driver-ksa-hubs">
              {KSA_CITIES.map((city) => (
                <option key={city.code} value={city.nameEn}>
                  {city.nameAr}
                </option>
              ))}
            </datalist>
            <datalist id="driver-ksa-checkpoints">
              {KSA_CHECKPOINTS.map((cp) => (
                <option key={cp.code} value={cp.nameEn}>
                  {cp.nameAr}
                </option>
              ))}
            </datalist>

            {/* Stacked Pick-up & Drop-off with Non-Overlapping Swap Pill */}
            <div className="space-y-3">
              <div>
                <label className="mb-1.5 block text-xs font-extrabold text-[#162657]">
                  {locale === 'ar-SA'
                    ? 'نقطة الانطلاق'
                    : locale === 'ur-PK'
                      ? 'روانگی کا مقام'
                      : 'Pick-up location'}
                </label>
                <input
                  type="text"
                  list="driver-ksa-hubs"
                  value={draft.originCity}
                  onChange={(e) => {
                    const nextOrigin = e.target.value;
                    const resolved = resolveCheckpointsForLegs([
                      { origin: nextOrigin, destination: draft.destinationCity },
                      ...(draft.extraRoutes ?? []),
                    ]);
                    const primaryCp = resolved[0]?.nameEn ?? '';
                    updateDraft({
                      originCity: nextOrigin,
                      checkpointName: primaryCp,
                      borderCrossing: primaryCp,
                    });
                  }}
                  placeholder={
                    locale === 'ar-SA'
                      ? 'مطار جدة / أي مدينة سعودية'
                      : locale === 'ur-PK'
                        ? 'روانگی کا مقام درج کریں'
                        : 'Jeddah Airport (KAIA) or any KSA city'
                  }
                  className="min-h-[54px] w-full rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-4 text-sm font-semibold text-[#111C44] placeholder:text-slate-400 focus:border-[#F47C20] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="block text-xs font-extrabold text-[#162657]">
                    {locale === 'ar-SA'
                      ? 'نقطة الوصول'
                      : locale === 'ur-PK'
                        ? 'منزل کا مقام'
                        : 'Drop-off location'}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const nextOrigin = draft.destinationCity;
                      const nextDest = draft.originCity;
                      const reverseMatch = UMRAH_STANDARD_CORRIDORS.find(
                        (c) =>
                          c.originCity.toLowerCase() === nextOrigin.toLowerCase() &&
                          c.destinationCity.toLowerCase() === nextDest.toLowerCase()
                      );
                      const resolved = resolveCheckpointsForRoute(nextOrigin, nextDest);
                      const primaryCp =
                        reverseMatch?.borderCrossing ?? resolved[0]?.nameEn ?? '';
                      updateDraft({
                        originCity: nextOrigin,
                        destinationCity: nextDest,
                        checkpointName: primaryCp,
                        borderCrossing: primaryCp,
                        ...(reverseMatch
                          ? {
                              tripType:
                                (reverseMatch.tripType as KashafWizardDraft['tripType']) ??
                                draft.tripType,
                            }
                          : {}),
                      });
                    }}
                    className="ft-press inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-extrabold text-[#162657] shadow-sm hover:border-[#F47C20] hover:text-[#F47C20]"
                    title={
                      locale === 'ar-SA'
                        ? 'تبديل الانطلاق والوصول'
                        : locale === 'ur-PK'
                          ? 'روانگی اور منزل تبدیل کریں'
                          : 'Swap Pick-up & Drop-off'
                    }
                    aria-label="Swap Origin and Destination"
                  >
                    <ArrowUpDown className="h-3.5 w-3.5" />
                    <span>
                      {locale === 'ar-SA' ? 'تبديل' : locale === 'ur-PK' ? 'تبدیل' : 'Swap'}
                    </span>
                  </button>
                </div>
                <input
                  type="text"
                  list="driver-ksa-hubs"
                  value={draft.destinationCity}
                  onChange={(e) => {
                    const nextDest = e.target.value;
                    const resolved = resolveCheckpointsForLegs([
                      { origin: draft.originCity, destination: nextDest },
                      ...(draft.extraRoutes ?? []),
                    ]);
                    const primaryCp = resolved[0]?.nameEn ?? '';
                    updateDraft({
                      destinationCity: nextDest,
                      checkpointName: primaryCp,
                      borderCrossing: primaryCp,
                    });
                  }}
                  placeholder={
                    locale === 'ar-SA'
                      ? 'فنادق مكة / أي مدينة سعودية'
                      : locale === 'ur-PK'
                        ? 'منزل درج کریں'
                        : 'Makkah Hotels or any KSA city'
                  }
                  className="min-h-[54px] w-full rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-4 text-sm font-semibold text-[#111C44] placeholder:text-slate-400 focus:border-[#F47C20] focus:bg-white focus:outline-none"
                />
              </div>

              {/* Auto-Detected Saudi Checkpoints & Editable Override */}
              {(() => {
                const routeCheckpoints = resolveCheckpointsForLegs([
                  { origin: draft.originCity, destination: draft.destinationCity },
                  ...(draft.extraRoutes ?? []),
                ]);
                const activeCheckpoint = draft.checkpointName || draft.borderCrossing || '';
                return (
                  <div className="rounded-2xl border border-slate-200/80 bg-[#F8FAFC] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-extrabold text-[#162657]">
                        {locale === 'ar-SA'
                          ? 'نقطة التفتيش / الميقات (تلقائي)'
                          : locale === 'ur-PK'
                            ? 'چیک پوائنٹ / میقات (خودکار)'
                            : 'Saudi Checkpoint / Miqat (Auto)'}
                      </label>
                      {routeCheckpoints.length > 0 && (
                        <span className="rounded-full bg-[#E6F4EC] px-2 py-0.5 text-[10px] font-extrabold text-[#006C35]">
                          {routeCheckpoints.length}{' '}
                          {locale === 'ar-SA'
                            ? 'نقطة'
                            : locale === 'ur-PK'
                              ? 'چیک پوائنٹس'
                              : 'detected'}
                        </span>
                      )}
                    </div>

                    {routeCheckpoints.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {routeCheckpoints.map((cp) => {
                          const isSelected = activeCheckpoint === cp.nameEn;
                          return (
                            <button
                              key={cp.code}
                              type="button"
                              onClick={() =>
                                updateDraft({
                                  checkpointName: cp.nameEn,
                                  borderCrossing: cp.nameEn,
                                })
                              }
                              className={`min-h-[32px] rounded-full border px-2.5 py-1 text-[11px] font-extrabold transition-colors ${
                                isSelected
                                  ? 'border-[#006C35] bg-[#006C35] text-white'
                                  : 'border-slate-200 bg-white text-[#162657] hover:border-[#006C35]'
                              }`}
                            >
                              {locale === 'ar-SA' ? cp.nameAr : cp.nameEn}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <input
                      type="text"
                      list="driver-ksa-checkpoints"
                      value={activeCheckpoint}
                      onChange={(e) =>
                        updateDraft({
                          checkpointName: e.target.value,
                          borderCrossing: e.target.value,
                        })
                      }
                      placeholder={
                        locale === 'ar-SA'
                          ? 'اختر أو اكتب نقطة التفتيش (اختياري)'
                          : locale === 'ur-PK'
                            ? 'چیک پوائنٹ منتخب کریں یا لکھیں (اختیاری)'
                            : 'Auto-filled checkpoint (or type custom)'
                      }
                      className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-[#111C44] placeholder:text-slate-400 focus:border-[#F47C20] focus:outline-none"
                    />
                  </div>
                );
              })()}
            </div>

            {/* Bottom Two-Column Row: Journey Date + Journey Time & Now Badge */}
            <div className="mt-4 grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-extrabold text-[#162657]">
                  {locale === 'ar-SA'
                    ? 'تاريخ الرحلة'
                    : locale === 'ur-PK'
                      ? 'سفر کی تاریخ'
                      : 'Journey date'}
                </label>
                <input
                  type="date"
                  dir="ltr"
                  value={normalizeIsoDate(draft.tripDate)}
                  onChange={(e) => updateDraft({ tripDate: normalizeIsoDate(e.target.value) })}
                  className="min-h-[52px] w-full min-w-0 rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-3 text-sm font-extrabold text-[#111C44] focus:border-[#F47C20] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="min-w-0">
                <div className="mb-1.5 flex items-center justify-between gap-1">
                  <label className="truncate text-xs font-extrabold text-[#162657]">
                    {locale === 'ar-SA'
                      ? 'وقت الرحلة'
                      : locale === 'ur-PK'
                        ? 'سفر کا وقت'
                        : 'Journey time'}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      updateDraft({
                        tripDate: now.toISOString().slice(0, 10),
                        tripTime: now.toTimeString().slice(0, 5),
                      });
                    }}
                    className="shrink-0 rounded-lg bg-[#FFEBD6] px-2.5 py-0.5 text-xs font-bold text-[#D9650F] transition-colors hover:bg-[#F47C20] hover:text-white"
                  >
                    {locale === 'ar-SA' ? 'الآن' : locale === 'ur-PK' ? 'ابھی' : 'Now'}
                  </button>
                </div>
                <input
                  type="time"
                  dir="ltr"
                  value={draft.tripTime}
                  onChange={(e) => updateDraft({ tripTime: e.target.value })}
                  className="min-h-[52px] w-full min-w-0 rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-3 text-sm font-extrabold text-[#111C44] focus:border-[#F47C20] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            {/* Additional Multi-Leg Routes */}
            {(draft.extraRoutes ?? []).length > 0 && (
              <div className="mt-4 space-y-2.5 border-t border-slate-200/80 pt-4">
                {(draft.extraRoutes ?? []).map((leg, idx) => (
                  <div
                    key={`leg-${idx}`}
                    className="ft-pop-in grid grid-cols-1 items-center gap-2 rounded-2xl border border-slate-200/80 bg-[#F8FAFC] p-3 sm:grid-cols-[1fr_auto_1fr_auto]"
                  >
                    <input
                      type="text"
                      list="driver-ksa-hubs"
                      value={leg.origin}
                      onChange={(e) => {
                        const next = [...(draft.extraRoutes ?? [])];
                        next[idx] = { ...leg, origin: e.target.value };
                        const resolved = resolveCheckpointsForLegs([
                          { origin: draft.originCity, destination: draft.destinationCity },
                          ...next,
                        ]);
                        const primaryCp =
                          draft.checkpointName || resolved[0]?.nameEn || '';
                        updateDraft({
                          extraRoutes: next,
                          ...(primaryCp
                            ? { checkpointName: primaryCp, borderCrossing: primaryCp }
                            : {}),
                        });
                      }}
                      placeholder={
                        locale === 'ar-SA'
                          ? `نقطة انطلاق ${idx + 2}`
                          : locale === 'ur-PK'
                            ? `روانگی ${idx + 2}`
                            : `Leg ${idx + 2} Origin`
                      }
                      className="min-h-[48px] w-full rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-3.5 text-sm font-bold text-[#162657] focus:border-[#F47C20] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = [...(draft.extraRoutes ?? [])];
                        next[idx] = { origin: leg.destination, destination: leg.origin };
                        updateDraft({ extraRoutes: next });
                      }}
                      className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-[#162657] shadow-sm hover:border-[#F47C20] hover:text-[#F47C20]"
                      aria-label="Swap route leg"
                    >
                      <ArrowLeftRight className="h-4 w-4" />
                    </button>
                    <input
                      type="text"
                      list="driver-ksa-hubs"
                      value={leg.destination}
                      onChange={(e) => {
                        const next = [...(draft.extraRoutes ?? [])];
                        next[idx] = { ...leg, destination: e.target.value };
                        const resolved = resolveCheckpointsForLegs([
                          { origin: draft.originCity, destination: draft.destinationCity },
                          ...next,
                        ]);
                        const primaryCp =
                          draft.checkpointName || resolved[0]?.nameEn || '';
                        updateDraft({
                          extraRoutes: next,
                          ...(primaryCp
                            ? { checkpointName: primaryCp, borderCrossing: primaryCp }
                            : {}),
                        });
                      }}
                      placeholder={
                        locale === 'ar-SA'
                          ? `نقطة وصول ${idx + 2}`
                          : locale === 'ur-PK'
                            ? `منزل ${idx + 2}`
                            : `Leg ${idx + 2} Destination`
                      }
                      className="min-h-[48px] w-full rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-3.5 text-sm font-bold text-[#162657] focus:border-[#F47C20] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = (draft.extraRoutes ?? []).filter((_, i) => i !== idx);
                        updateDraft({ extraRoutes: next });
                      }}
                      className="flex h-10 w-10 items-center justify-center rounded-full text-red-600 hover:bg-red-50"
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
              className="mt-4 flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-slate-300 bg-[#FAFBFD] px-4 text-xs font-extrabold text-[#162657] transition-colors hover:border-[#F47C20] hover:bg-[#FFF9F4] hover:text-[#D9650F]"
            >
              <Plus className="h-4 w-4" />
              <span>
                {locale === 'ar-SA'
                  ? 'إضافة مسار إضافي'
                  : locale === 'ur-PK'
                    ? 'مزید روٹ شامل کریں'
                    : 'Add Another Route'}
              </span>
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

          {/* 16-Point Inspection hidden from Driver UI (default checklist kept in PDF/sync payload) */}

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

          {/* 1 Huge Primary Action Button (>= 68px touch target, trilingual EN/AR/UR) */}
          <button
            type="button"
            disabled={submitting || isGenerating || isSaving}
            onClick={() => void handleGenerateAndSend()}
            className="ft-press flex min-h-[68px] w-full items-center justify-center gap-3 rounded-2xl bg-[#F47C20] px-5 text-lg font-black text-white shadow-lg hover:bg-[#D9650F] hover:text-white disabled:opacity-60 sm:text-xl"
          >
            {submitting || isGenerating ? (
              <FileCheck2 className="h-6 w-6 shrink-0 animate-pulse sm:h-7 sm:w-7" />
            ) : (
              <Send className="h-6 w-6 shrink-0 sm:h-7 sm:w-7" />
            )}
            <span className="truncate">
              {submitting || isGenerating
                ? locale === 'ar-SA'
                  ? 'جاري إعداد الكشف...'
                  : locale === 'ur-PK'
                    ? 'کَشَف تیار ہو رہا ہے...'
                    : 'Generating Manifest...'
                : locale === 'ar-SA'
                  ? 'إصدار وإرسال الكشف (PDF)'
                  : locale === 'ur-PK'
                    ? 'کَشَف جاری اور ارسال کریں (PDF)'
                    : 'Generate & Send Manifest (PDF)'}
            </span>
          </button>

          {/* Post-Issue Success & One-Tap WhatsApp Share / View PDF */}
          {statusMessage && (
            <div className="space-y-3 rounded-3xl border border-[#162657]/20 bg-white p-5 shadow-[0_8px_24px_rgba(17,28,68,0.05)]">
              <div className="flex items-start gap-2.5 text-sm font-black text-[#162657] sm:text-base">
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[#F47C20]" />
                <span className="min-w-0 break-words">{statusMessage}</span>
              </div>

              {issuedHash && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <button
                    type="button"
                    disabled={isSharing}
                    onClick={() => void generateAndShare(buildPdfInput())}
                    className="flex min-h-[58px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-black text-white shadow-sm sm:text-base"
                  >
                    <Share2 className="h-5 w-5 shrink-0" />
                    <span>
                      {locale === 'ar-SA'
                        ? 'مشاركة واتساب / PDF'
                        : locale === 'ur-PK'
                          ? 'واٹس ایپ شیئر / PDF'
                          : 'WhatsApp Share'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void generateAndSaveLocal(buildPdfInput())}
                    className="flex min-h-[58px] items-center justify-center gap-2 rounded-xl border-2 border-saudi-green bg-surface-pure px-4 text-sm font-black text-saudi-green-dark sm:text-base"
                  >
                    <Download className="h-5 w-5 shrink-0" />
                    <span>
                      {locale === 'ar-SA'
                        ? 'عرض / حفظ PDF'
                        : locale === 'ur-PK'
                          ? 'PDF دیکھیں / محفوظ کریں'
                          : 'View / Save PDF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleNewTrip}
                    className="flex min-h-[58px] items-center justify-center gap-2 rounded-xl border-2 border-slate-400 bg-surface-pure px-4 text-sm font-black text-slate-800 sm:text-base"
                  >
                    <RotateCcw className="h-5 w-5 shrink-0" />
                    <span>
                      {locale === 'ar-SA'
                        ? 'رحلة جديدة'
                        : locale === 'ur-PK'
                          ? 'نیا سفر'
                          : 'New Trip'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}
        </main>
        </LocationRequiredGate>
      )}
    </div>
  );
}
