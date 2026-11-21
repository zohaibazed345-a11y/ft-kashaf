'use client';

import * as React from 'react';
import {
  CheckCircle2,
  CloudUpload,
  Download,
  FileCheck2,
  RotateCcw,
  Share2,
} from 'lucide-react';
import { useAuth } from '@/components/providers/auth-provider';
import { useLanguage } from '@/components/providers/language-provider';
import { useOfflineStatus } from '@/hooks/use-offline-status';
import { useKashafPdfActions } from '@/hooks/use-kashaf-pdf-actions';
import { SignaturePad } from '@/components/driver/signature-pad';
import { Button } from '@/components/ui/button';
import { captureSingleManifestPoint } from '@/lib/telemetry/gps-tracker';
import { getCachedMasterData, saveOfflineManifest } from '@/lib/offline/offline-store';
import { runTwoWaySync } from '@/lib/offline/sync-engine';
import type { KashafPdfInput } from '@/lib/pdf/kashaf-pdf';
import type { KashafWizardDraft } from '@/lib/driver/wizard-draft';

interface CachedCompany {
  id: string;
  nameAr: string;
  nameEn: string;
  crNumber: string;
  tgaLicenseNumber: string;
}

export interface WizardStep4Props {
  draft: KashafWizardDraft;
  onChange: (patch: Partial<KashafWizardDraft>) => void;
  onBack: () => void;
  onResetNewManifest: () => void;
}

export function WizardStep4({
  draft,
  onChange,
  onBack,
  onResetNewManifest,
}: WizardStep4Props) {
  const { user } = useAuth();
  const { locale, isRtl, t } = useLanguage();
  const { isOnline } = useOfflineStatus();
  const {
    isGenerating,
    isSaving,
    isSharing,
    isArchiving,
    lastSavedPath,
    lastArchiveUrl,
    error,
    generateAndSaveLocal,
    generateAndShare,
    archiveToCloud,
  } = useKashafPdfActions();

  const [companyMeta, setCompanyMeta] = React.useState<CachedCompany | null>(null);
  const [issuing, setIssuing] = React.useState(false);
  const [issuedHash, setIssuedHash] = React.useState<string | null>(
    draft.sha256Hash
  );
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    void getCachedMasterData<CachedCompany[]>('companies').then((list) => {
      if (Array.isArray(list) && list[0]) {
        setCompanyMeta(list[0]);
      }
    });
  }, []);

  const buildPdfInput = React.useCallback(
    (overrideGps?: { latitude: number; longitude: number; recordedAt: number } | null): KashafPdfInput => {
      const gps = overrideGps ?? draft.gpsStamp;
      return {
        manifestNumber: draft.manifestNumber,
        status: 'ISSUED',
        issuedAt: new Date().toISOString(),
        company: {
          id: companyMeta?.id ?? user?.companyId ?? 'unassigned',
          nameAr: companyMeta?.nameAr ?? t('brand.company'),
          nameEn: companyMeta?.nameEn ?? 'FT International Services',
          crNumber: companyMeta?.crNumber ?? 'PENDING-CR',
          tgaLicenseNumber: companyMeta?.tgaLicenseNumber ?? 'PENDING-TGA',
        },
        driver: {
          id: draft.driverId || user?.driverId || user?.userId || 'unassigned',
          fullNameAr: draft.driverNameAr || '-',
          fullNameEn: draft.driverNameEn || '-',
          identityType: draft.identityType,
          identityNumber: draft.identityNumber,
          nationality: draft.nationality || '-',
          licenseNumber: draft.licenseNumber || '-',
          licenseExpiryDate: '-',
        },
        vehicle: {
          id: draft.vehicleId || 'unassigned',
          plateNumberAr: draft.plateNumberAr,
          plateNumberEn: draft.plateNumberEn,
          plateType: 'PUBLIC_TRANSPORT',
          chassisNumber: draft.chassisNumber || '-',
          sequenceNumber: draft.sequenceNumber || '-',
        },
        route: {
          originCity: draft.originCity,
          destinationCity: draft.destinationCity,
          borderCrossing: draft.checkpointName || draft.borderCrossing || null,
        },
        cargo: {
          descriptionAr:
            draft.umrahGroupName ||
            draft.cargoDescriptionAr ||
            'Umrah Pilgrim Group',
          descriptionEn:
            `${draft.umrahGroupName || 'Umrah Group'} (${draft.mutamerCount || 0} Mutamers${draft.hotelName ? ` — ${draft.hotelName}` : ''})`,
          totalWeightKg: Number(draft.mutamerCount) || 0,
          sealNumber: draft.nusukPermitNumber || draft.sealNumber || null,
        },
        signatureDataUrl: draft.signatureDataUrl,
        gps: gps
          ? {
              latitude: gps.latitude,
              longitude: gps.longitude,
              recordedAt: gps.recordedAt,
            }
          : null,
      };
    },
    [companyMeta, draft, t, user]
  );

  const handleCaptureGpsAndSign = async () => {
    setIssuing(true);
    setStatusMessage(null);
    let capturedGps = draft.gpsStamp;

    try {
      const driverId = draft.driverId || user?.driverId || user?.userId || '';
      if (driverId) {
        try {
          const sample = await captureSingleManifestPoint({
            driverId,
            vehicleId: draft.vehicleId || undefined,
            manifestId: draft.id,
          });
          capturedGps = {
            latitude: sample.latitude,
            longitude: sample.longitude,
            recordedAt: sample.recordedAt,
          };
          onChange({ gpsStamp: capturedGps });
        } catch {
          // Proceed even if GPS hardware is unavailable indoors
        }
      }

      const pdfInput = buildPdfInput(capturedGps);
      const result = await generateAndSaveLocal(pdfInput);

      if (result) {
        const now = Date.now();
        setIssuedHash(result.pdf.sha256Hash);
        onChange({
          status: 'ISSUED',
          sha256Hash: result.pdf.sha256Hash,
        });

        await saveOfflineManifest(
          {
            id: draft.id,
            manifestNumber: draft.manifestNumber,
            driverId: draft.driverId || user?.driverId || user?.userId || '',
            vehicleId: draft.vehicleId,
            status: 'ISSUED',
            syncStatus: 'PENDING_SYNC',
            payload: {
              ...pdfInput.route,
              tripType: draft.tripType,
              umrahGroupName: draft.umrahGroupName,
              mutamerCount: Number(draft.mutamerCount) || 0,
              groupNationality: draft.groupNationality,
              hotelName: draft.hotelName || null,
              flightNumber: draft.flightNumber || null,
              nusukPermitNumber: draft.nusukPermitNumber || null,
              luggageCount: Number(draft.luggageCount) || 0,
              checkpointName: draft.checkpointName || draft.borderCrossing || null,
              cargoDescriptionAr: pdfInput.cargo.descriptionAr,
              cargoDescriptionEn: pdfInput.cargo.descriptionEn,
              totalWeightKg: pdfInput.cargo.totalWeightKg,
              sealNumber: pdfInput.cargo.sealNumber,
            },
            sha256Hash: result.pdf.sha256Hash,
            updatedAt: now,
            createdAt: now,
          },
          'MANIFEST_SIGN'
        );

        setStatusMessage(
          isRtl
            ? 'تم إصدار كشف النقل وحفظه محلياً وجدولته للمزامنة.'
            : 'Kashaf manifest issued, saved locally, and queued for sync.'
        );
      }
    } finally {
      setIssuing(false);
    }
  };

  const handleCloudArchiveAndSync = async () => {
    if (!isOnline) {
      setStatusMessage(
        isRtl
          ? 'الجهاز غير متصل حالياً — الكشف محفوظ في قائمة المزامنة وسيتم رفعه تلقائياً عند توفر الاتصال.'
          : 'Device is offline — manifest is queued and will sync automatically when connectivity returns.'
      );
      return;
    }

    const pdfInput = buildPdfInput();
    await archiveToCloud(pdfInput, {
      manifestId: draft.id,
      driverId: draft.driverId || user?.driverId || user?.userId || '',
    });
    await runTwoWaySync();
    setStatusMessage(
      isRtl
        ? 'تمت مزامنة وأرشفة كشف النقل في السحابة بنجاح.'
        : 'Manifest archived to Vercel Blob and synced successfully.'
    );
  };

  return (
    <div className="space-y-6">
      {/* Pre-Issue Summary Card */}
      <section className="rounded-2xl border-2 border-slate-200 bg-surface-muted p-5">
        <div className="flex items-center gap-3 border-b border-slate-300 pb-3">
          <FileCheck2 className="h-6 w-6 text-saudi-green" />
          <h2 className="text-lg font-extrabold text-slate-deep">
            {isRtl ? 'مراجعة بيانات كشف النقل قبل الإصدار' : 'Pre-Issue Manifest Summary'}
          </h2>
        </div>

        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="font-bold text-slate-500">
              {isRtl ? 'رقم الكشف' : 'Manifest Serial'}
            </dt>
            <dd className="font-extrabold text-saudi-green-dark" dir="ltr">
              {draft.manifestNumber}
            </dd>
          </div>
          <div>
            <dt className="font-bold text-slate-500">
              {isRtl ? 'السائق والهوية' : 'Driver & ID'}
            </dt>
            <dd className="font-bold text-slate-deep">
              {draft.driverNameAr || draft.driverNameEn} ({draft.identityNumber})
            </dd>
          </div>
          <div>
            <dt className="font-bold text-slate-500">
              {isRtl ? 'اللوحة السعودية' : 'Saudi Plate'}
            </dt>
            <dd className="font-bold text-slate-deep">
              {draft.plateNumberEn} / {draft.plateNumberAr}
            </dd>
          </div>
          <div>
            <dt className="font-bold text-slate-500">
              {isRtl ? 'المجموعة وعدد المعتمرين' : 'Umrah Group & Mutamers'}
            </dt>
            <dd className="font-bold text-slate-deep">
              {draft.umrahGroupName || '-'} ({draft.mutamerCount || 0}{' '}
              {isRtl ? 'معتمر' : 'Mutamers'})
              {draft.nusukPermitNumber ? ` • ${draft.nusukPermitNumber}` : ''}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="font-bold text-slate-500">
              {isRtl ? 'مسار العمرة والفندق' : 'Umrah Route & Hotel'}
            </dt>
            <dd className="font-bold text-slate-deep">
              {draft.originCity} → {draft.destinationCity}
              {draft.hotelName ? ` • ${draft.hotelName}` : ''}
              {draft.checkpointName || draft.borderCrossing
                ? ` (${draft.checkpointName || draft.borderCrossing})`
                : ''}
            </dd>
          </div>
        </dl>
      </section>

      {/* Digital Signature Pad */}
      <section className="rounded-2xl border-2 border-slate-200 bg-surface-pure p-5">
        <SignaturePad
          value={draft.signatureDataUrl}
          onChange={(dataUrl) => onChange({ signatureDataUrl: dataUrl })}
        />
      </section>

      {/* Issue / Sign Primary CTA */}
      <Button
        type="button"
        variant="primary"
        disabled={issuing || isGenerating || isSaving}
        onClick={() => void handleCaptureGpsAndSign()}
        className="w-full"
      >
        <CheckCircle2 className="h-5 w-5" />
        <span>
          {issuing || isGenerating
            ? isRtl
              ? 'جاري التوقيع وإصدار ملف PDF...'
              : 'Signing & Generating Kashaf PDF...'
            : isRtl
              ? 'تثبيت الموقع وتوقيع وإصدار الكشف (PDF)'
              : 'Capture GPS, Sign & Issue Kashaf PDF'}
        </span>
      </Button>

      {statusMessage && (
        <div className="rounded-xl border-2 border-saudi-green bg-saudi-green-light p-4 text-sm font-bold text-saudi-green-dark">
          <p>{statusMessage}</p>
          {lastSavedPath && (
            <p className="mt-1 text-xs" dir="ltr">
              Saved: {lastSavedPath}
            </p>
          )}
          {issuedHash && (
            <p className="mt-1 break-all text-xs" dir="ltr">
              SHA-256: {issuedHash}
            </p>
          )}
          {lastArchiveUrl && (
            <p className="mt-1 break-all text-xs" dir="ltr">
              Cloud Archive: {lastArchiveUrl}
            </p>
          )}
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl border-2 border-red-600 bg-red-50 p-4 text-sm font-bold text-red-700"
        >
          {error}
        </p>
      )}

      {/* Post-Sign Actions */}
      {issuedHash && (
        <section className="grid gap-3 sm:grid-cols-2">
          <Button
            type="button"
            variant="outline"
            disabled={isSaving}
            onClick={() => void generateAndSaveLocal(buildPdfInput())}
          >
            <Download className="h-5 w-5 text-saudi-green" />
            <span>{t('status.savePdf')}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            disabled={isSharing}
            onClick={() => void generateAndShare(buildPdfInput())}
          >
            <Share2 className="h-5 w-5 text-saudi-green" />
            <span>{t('status.sharePdf')}</span>
          </Button>

          <Button
            type="button"
            variant="secondary"
            disabled={isArchiving}
            onClick={() => void handleCloudArchiveAndSync()}
          >
            <CloudUpload className="h-5 w-5" />
            <span>
              {isRtl ? 'مزامنة وأرشفة في السحابة' : 'Sync & Archive to Cloud'}
            </span>
          </Button>

          <Button
            type="button"
            variant="warning"
            onClick={onResetNewManifest}
          >
            <RotateCcw className="h-5 w-5" />
            <span>{isRtl ? 'بدء كشف جديد' : 'Start New Manifest'}</span>
          </Button>
        </section>
      )}

      <Button type="button" variant="outline" onClick={onBack} className="w-full">
        {t('wizard.prevStep')}
      </Button>
    </div>
  );
}
