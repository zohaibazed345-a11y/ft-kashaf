import { DEFAULT_INSPECTION_CHECKLIST, type Company, type Driver, type Vehicle } from '@/db/schema';
import type { KashafWizardDraft } from '@/lib/driver/wizard-draft';
import type { KashafPdfInput } from '@/lib/pdf/kashaf-pdf';
import type {
  CachedCompanyProfile,
  CachedDriverProfile,
} from '@/components/providers/auth-provider';

export interface BuildDriverKashafPdfInputParams {
  draft: KashafWizardDraft;
  company?: Company | CachedCompanyProfile | null;
  driverProfile?: Driver | CachedDriverProfile | null;
  vehicle?: Vehicle | null;
  user?: {
    userId?: string;
    companyId?: string;
    driverId?: string | null;
  } | null;
  fallbackCompanyNameAr?: string;
  customerNameOverride?: string;
  notesOverride?: string | null;
  gpsOverride?: { latitude: number; longitude: number; recordedAt: number } | null;
  signatureDataUrlOverride?: string | null;
  baseUrl?: string;
}

/**
 * Canonical 4-page Bilingual A4 KashafPdfInput builder shared across Driver apps
 * so standard `/driver` and `/driver-voice` produce 100% identical PDFs.
 */
export function buildDriverKashafPdfInput({
  draft,
  company,
  driverProfile,
  vehicle,
  user,
  fallbackCompanyNameAr = 'شركة إف تي إنترناشونال للخدمات',
  customerNameOverride,
  notesOverride,
  gpsOverride,
  signatureDataUrlOverride,
  baseUrl,
}: BuildDriverKashafPdfInputParams): KashafPdfInput {
  const gps = gpsOverride !== undefined ? gpsOverride : draft.gpsStamp;
  const groupTitle =
    customerNameOverride?.trim() ||
    draft.customerName.trim() ||
    draft.umrahGroupName.trim() ||
    draft.passengers[0]?.fullName?.trim() ||
    'Umrah Group';
  const paxCount = draft.passengers.length || Number(draft.mutamerCount) || 0;
  const effectiveNotes =
    notesOverride !== undefined ? notesOverride : draft.notes?.trim() || null;

  const resolvedLicenseExpiry =
    driverProfile && 'licenseExpiryDate' in driverProfile && driverProfile.licenseExpiryDate
      ? String(driverProfile.licenseExpiryDate)
      : '-';

  return {
    manifestNumber: draft.manifestNumber,
    status: 'ISSUED',
    issuedAt: new Date().toISOString(),
    company: {
      id: company?.id ?? user?.companyId ?? 'ft-international',
      nameAr: company?.nameAr ?? fallbackCompanyNameAr,
      nameEn: company?.nameEn ?? 'FT International Services',
      crNumber: company?.crNumber ?? '7054629014',
      tgaLicenseNumber: company?.tgaLicenseNumber ?? '35/00009662',
      logoUrl: company?.logoUrl ?? null,
      officeAddress: company?.officeAddress ?? null,
    },
    driver: {
      id: draft.driverId || driverProfile?.id || user?.driverId || user?.userId || 'driver',
      fullNameAr:
        draft.driverNameAr || driverProfile?.fullNameAr || draft.driverNameEn || '-',
      fullNameEn: draft.driverNameEn || driverProfile?.fullNameEn || '-',
      identityType:
        draft.identityType ||
        (driverProfile?.identityType as KashafWizardDraft['identityType']) ||
        'IQAMA',
      identityNumber: draft.identityNumber || driverProfile?.identityNumber || '-',
      nationality: draft.nationality || driverProfile?.nationality || 'Pakistan',
      licenseNumber: draft.licenseNumber || driverProfile?.licenseNumber || '-',
      licenseExpiryDate: resolvedLicenseExpiry,
      mobileNumber: driverProfile?.mobileNumber ?? null,
      driverCardNumber:
        draft.driverCardNumber ||
        driverProfile?.driverCardNumber ||
        driverProfile?.identityNumber ||
        null,
    },
    vehicle: {
      id: draft.vehicleId || vehicle?.id || 'vehicle',
      plateNumberAr:
        draft.plateNumberAr ||
        vehicle?.plateNumberAr ||
        draft.plateNumberEn ||
        vehicle?.plateNumberEn ||
        '-',
      plateNumberEn: draft.plateNumberEn || vehicle?.plateNumberEn || '-',
      plateType: vehicle?.plateType || draft.vehicleModel || '-',
      vehicleModel: draft.vehicleModel || vehicle?.vehicleModel || '-',
      operatingCardNumber:
        draft.operatingCardNumber ||
        vehicle?.operatingCardNumber ||
        driverProfile?.operatingCardNumber ||
        null,
      chassisNumber: draft.chassisNumber || vehicle?.chassisNumber || '-',
      sequenceNumber: draft.sequenceNumber || vehicle?.sequenceNumber || '-',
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
      notes: effectiveNotes,
    },
    passengers: draft.passengers,
    inspectionChecklist: draft.inspectionChecklist ?? DEFAULT_INSPECTION_CHECKLIST,
    signatureDataUrl:
      signatureDataUrlOverride !== undefined
        ? signatureDataUrlOverride
        : draft.signatureDataUrl,
    gps: gps ?? null,
    ...(baseUrl ? { baseUrl } : {}),
  };
}
