import { v4 as uuidv4 } from 'uuid';
import type { IdentityType } from '@/db/schema';
import { generateKashafManifestNumber } from '@/lib/compliance/ksa-corridors';
import {
  cacheMasterData,
  getCachedMasterData,
  saveOfflineManifest,
} from '@/lib/offline/offline-store';

export const ACTIVE_DRAFT_CACHE_KEY = 'active_kashaf_draft';

export interface GpsStamp {
  latitude: number;
  longitude: number;
  recordedAt: number;
}

export interface KashafWizardDraft {
  id: string;
  manifestNumber: string;
  status: string;
  // Step 1: Driver & Vehicle
  driverId: string;
  driverNameAr: string;
  driverNameEn: string;
  identityType: IdentityType;
  identityNumber: string;
  nationality: string;
  licenseNumber: string;
  vehicleId: string;
  plateLettersEn: string;
  plateDigits: string;
  plateNumberEn: string;
  plateNumberAr: string;
  chassisNumber: string;
  sequenceNumber: string;
  // Step 2: Cargo & Waybill
  cargoDescriptionAr: string;
  cargoDescriptionEn: string;
  totalWeightKg: string;
  sealNumber: string;
  packageCount: string;
  // Step 3 & 4: Route, Border, Signature & Verification
  originCity: string;
  destinationCity: string;
  borderCrossing: string;
  signatureDataUrl: string | null;
  gpsStamp: GpsStamp | null;
  sha256Hash: string | null;
  updatedAt: number;
}

export function createEmptyWizardDraft(driverId: string = ''): KashafWizardDraft {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : uuidv4();

  return {
    id,
    manifestNumber: generateKashafManifestNumber(),
    status: 'DRAFT',
    driverId,
    driverNameAr: '',
    driverNameEn: '',
    identityType: 'IQAMA',
    identityNumber: '',
    nationality: '',
    licenseNumber: '',
    vehicleId: '',
    plateLettersEn: '',
    plateDigits: '',
    plateNumberEn: '',
    plateNumberAr: '',
    chassisNumber: '',
    sequenceNumber: '',
    cargoDescriptionAr: '',
    cargoDescriptionEn: '',
    totalWeightKg: '',
    sealNumber: '',
    packageCount: '',
    originCity: '',
    destinationCity: '',
    borderCrossing: '',
    signatureDataUrl: null,
    gpsStamp: null,
    sha256Hash: null,
    updatedAt: Date.now(),
  };
}

export async function loadActiveWizardDraft(): Promise<KashafWizardDraft | null> {
  return getCachedMasterData<KashafWizardDraft>(ACTIVE_DRAFT_CACHE_KEY);
}

export async function saveActiveWizardDraft(
  draft: KashafWizardDraft
): Promise<void> {
  await cacheMasterData(ACTIVE_DRAFT_CACHE_KEY, {
    ...draft,
    updatedAt: Date.now(),
  });
}

export async function saveDraftToManifestStore(
  draft: KashafWizardDraft
): Promise<{ manifestId: string; idempotencyKey: string }> {
  const now = Date.now();
  await saveActiveWizardDraft(draft);

  return saveOfflineManifest(
    {
      id: draft.id,
      manifestNumber: draft.manifestNumber,
      driverId: draft.driverId,
      vehicleId: draft.vehicleId,
      status: draft.status || 'DRAFT',
      syncStatus: 'LOCAL_DRAFT',
      payload: {
        driverNameAr: draft.driverNameAr,
        driverNameEn: draft.driverNameEn,
        identityType: draft.identityType,
        identityNumber: draft.identityNumber,
        nationality: draft.nationality,
        licenseNumber: draft.licenseNumber,
        plateNumberEn: draft.plateNumberEn,
        plateNumberAr: draft.plateNumberAr,
        chassisNumber: draft.chassisNumber,
        sequenceNumber: draft.sequenceNumber,
        cargoDescriptionAr: draft.cargoDescriptionAr,
        cargoDescriptionEn: draft.cargoDescriptionEn,
        totalWeightKg: Number(draft.totalWeightKg) || 0,
        sealNumber: draft.sealNumber || null,
        packageCount: Number(draft.packageCount) || 0,
        originCity: draft.originCity,
        destinationCity: draft.destinationCity,
        borderCrossing: draft.borderCrossing || null,
      },
      sha256Hash: draft.sha256Hash ?? undefined,
      updatedAt: now,
      createdAt: now,
    },
    'MANIFEST_DRAFT_SAVE'
  );
}
