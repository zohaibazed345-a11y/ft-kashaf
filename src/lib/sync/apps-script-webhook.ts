import type { InspectionChecklist } from '@/db/schema';

export const DEFAULT_APPS_SCRIPT_WEBHOOK_URL =
  'https://script.google.com/macros/s/AKfycbwzuM7oJS8BYBRdCqqVetwJG6lm-kb58cyuzjC2u5WmhwkH4LFLUfH6EzLEor7Z7QfW/exec';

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

/**
 * Optional non-blocking mirror to the FT International Services Google Sheet Apps Script webhook.
 * Never throws or blocks manifest generation/sync if the webhook is slow or unreachable.
 */
export async function mirrorManifestToAppsScript(
  payload: AppsScriptMirrorPayload
): Promise<void> {
  if (process.env.APPS_SCRIPT_SYNC_ENABLED === 'false') {
    return;
  }

  const webhookUrl =
    process.env.APPS_SCRIPT_WEBHOOK_URL?.trim() ||
    DEFAULT_APPS_SCRIPT_WEBHOOK_URL;

  if (!webhookUrl) return;

  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'syncManifest',
        source: 'ft-kashaf-app',
        timestamp: new Date().toISOString(),
        ...payload,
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
