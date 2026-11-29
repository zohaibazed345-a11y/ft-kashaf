import type { InspectionChecklist } from '@/db/schema';

export interface AppsScriptPassengerPayload {
  fullName: string;
  passportNo: string;
  nationality: string;
  visaType: string;
}

export interface AppsScriptMirrorPayload {
  manifestId: string;
  manifestNumber: string;
  tripDate?: string | null;
  tripTime?: string | null;
  customerName?: string | null;
  originCity: string;
  destinationCity: string;
  driverId: string;
  vehicleId: string;
  operatingCardNumber?: string | null;
  driverCardNumber?: string | null;
  notes?: string | null;
  manifestRequest?: string | null;
  manifestStatus?: string | null;
  manifestUrl?: string | null;
  umrahGroupName?: string | null;
  mutamerCount?: number;
  hotelName?: string | null;
  inspectionChecklist?: InspectionChecklist | null;
  passengers?: AppsScriptPassengerPayload[];
}

const IQAMA_OR_NATIONAL_ID_RE = /^[12]\d{9}$/;

/**
 * Ensures `operatingCardNumber` strictly reflects the vehicle's official TGA Operation Card
 * (e.g. `35-00065881`..`35-00065886`) and never falls back to a 10-digit driver Iqama/ID.
 */
export function sanitizeOperatingCardNumber(
  candidate: string | null | undefined,
  vehicleOperatingCard?: string | null,
  driverCardOrIqama?: string | null
): string | null {
  const cleanVehicleCard = vehicleOperatingCard?.trim() || null;
  if (cleanVehicleCard && !IQAMA_OR_NATIONAL_ID_RE.test(cleanVehicleCard)) {
    return cleanVehicleCard;
  }

  const cleanCandidate = candidate?.trim() || null;
  if (!cleanCandidate) return null;

  const cleanDriverId = driverCardOrIqama?.trim() || null;
  if (cleanDriverId && cleanCandidate === cleanDriverId) {
    return null;
  }
  if (IQAMA_OR_NATIONAL_ID_RE.test(cleanCandidate)) {
    return null;
  }

  return cleanCandidate;
}

/**
 * Optional non-blocking mirror to a configured Google Sheet Apps Script webhook.
 * Fires ONLY when `process.env.APPS_SCRIPT_WEBHOOK_URL` is explicitly configured
 * and `process.env.APPS_SCRIPT_SYNC_ENABLED !== 'false'`.
 */
export async function mirrorManifestToAppsScript(
  payload: AppsScriptMirrorPayload
): Promise<void> {
  if (process.env.APPS_SCRIPT_SYNC_ENABLED === 'false') {
    return;
  }

  const webhookUrl = process.env.APPS_SCRIPT_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    return;
  }

  const safeOperatingCard = sanitizeOperatingCardNumber(
    payload.operatingCardNumber,
    null,
    payload.driverCardNumber
  );

  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'syncManifest',
        source: 'ft-kashaf-app',
        timestamp: new Date().toISOString(),
        ...payload,
        operatingCardNumber: safeOperatingCard,
      }),
      signal:
        typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
          ? AbortSignal.timeout(5000)
          : undefined,
    });
  } catch {
    // Non-blocking: ignore webhook network/timeout errors
  }
}
