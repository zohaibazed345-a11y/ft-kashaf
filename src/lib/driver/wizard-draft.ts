import { v4 as uuidv4 } from 'uuid';
import type { IdentityType, UmrahTripType } from '@/db/schema';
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
  // Step 1: Driver & Bus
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
  // Step 2: Pilgrims & Umrah Group
  tripType: UmrahTripType;
  umrahGroupName: string;
  mutamerCount: string;
  groupNationality: string;
  nusukPermitNumber: string;
  flightNumber: string;
  luggageCount: string;
  // Legacy fields kept for backward compatibility
  cargoDescriptionAr: string;
  cargoDescriptionEn: string;
  totalWeightKg: string;
  sealNumber: string;
  packageCount: string;
  // Step 3 & 4: Umrah Route, Hotel, Checkpoint, Signature & Verification
  originCity: string;
  destinationCity: string;
  hotelName: string;
  borderCrossing: string;
  checkpointName: string;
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
    tripType: 'AIRPORT_PICKUP',
    umrahGroupName: '',
    mutamerCount: '',
    groupNationality: '',
    nusukPermitNumber: '',
    flightNumber: '',
    luggageCount: '',
    cargoDescriptionAr: '',
    cargoDescriptionEn: '',
    totalWeightKg: '',
    sealNumber: '',
    packageCount: '',
    originCity: '',
    destinationCity: '',
    hotelName: '',
    borderCrossing: '',
    checkpointName: '',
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
        tripType: draft.tripType,
        umrahGroupName: draft.umrahGroupName,
        mutamerCount: Number(draft.mutamerCount) || 0,
        groupNationality: draft.groupNationality,
        hotelName: draft.hotelName || null,
        flightNumber: draft.flightNumber || null,
        nusukPermitNumber: draft.nusukPermitNumber || null,
        luggageCount: Number(draft.luggageCount) || 0,
        checkpointName: draft.checkpointName || draft.borderCrossing || null,
        cargoDescriptionAr: draft.umrahGroupName || draft.cargoDescriptionAr,
        cargoDescriptionEn: draft.umrahGroupName || draft.cargoDescriptionEn,
        totalWeightKg: Number(draft.luggageCount) || 0,
        sealNumber: draft.nusukPermitNumber || null,
        originCity: draft.originCity,
        destinationCity: draft.destinationCity,
        borderCrossing: draft.checkpointName || draft.borderCrossing || null,
      },
      sha256Hash: draft.sha256Hash ?? undefined,
      updatedAt: now,
      createdAt: now,
    },
    'MANIFEST_DRAFT_SAVE'
  );
}
