import { v4 as uuidv4 } from 'uuid';
import {
  DEFAULT_INSPECTION_CHECKLIST,
  type IdentityType,
  type InspectionChecklist,
  type UmrahTripType,
} from '@/db/schema';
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

export interface PassengerDraftRow {
  fullName: string;
  passportNo: string;
  nationality: string;
  visaType: string;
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
  driverCardNumber: string;
  operatingCardNumber: string;
  vehicleId: string;
  vehicleModel: string;
  plateLettersEn: string;
  plateDigits: string;
  plateNumberEn: string;
  plateNumberAr: string;
  chassisNumber: string;
  sequenceNumber: string;
  // Step 2: Pilgrims & Umrah Group / Trips Sheet
  tripType: UmrahTripType;
  tripDate: string;
  tripTime: string;
  customerName: string;
  umrahGroupName: string;
  mutamerCount: string;
  groupNationality: string;
  nusukPermitNumber: string;
  flightNumber: string;
  luggageCount: string;
  notes: string;
  passengers: PassengerDraftRow[];
  inspectionChecklist: InspectionChecklist;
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

  const nowDate = new Date();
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
    driverCardNumber: '',
    operatingCardNumber: '',
    vehicleId: '',
    vehicleModel: 'Hyundai Staria',
    plateLettersEn: '',
    plateDigits: '',
    plateNumberEn: '',
    plateNumberAr: '',
    chassisNumber: '',
    sequenceNumber: '',
    tripType: 'AIRPORT_PICKUP',
    tripDate: nowDate.toISOString().slice(0, 10),
    tripTime: nowDate.toTimeString().slice(0, 5),
    customerName: '',
    umrahGroupName: '',
    mutamerCount: '',
    groupNationality: '',
    nusukPermitNumber: '',
    flightNumber: '',
    luggageCount: '',
    notes: '',
    passengers: [],
    inspectionChecklist: { ...DEFAULT_INSPECTION_CHECKLIST },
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
