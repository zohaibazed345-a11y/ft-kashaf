import {
  getCurrentGpsPosition,
  startGpsTrackingWatch,
  type GpsPositionSample,
  type GpsWatchHandle,
} from './gps-bridge';
import { recordOfflineGpsBreadcrumb } from '@/lib/offline/offline-store';
import { getOrCreateDeviceId, loadOfflineAuthSession } from '@/lib/offline/auth-session';

export interface DriverGpsContext {
  driverId: string;
  vehicleId?: string;
  manifestId?: string;
}

export interface StartDriverGpsTrackerParams extends DriverGpsContext {
  intervalMs?: number;
  isOnline: boolean;
  onSampleRecorded?: (sample: GpsPositionSample) => void;
  onError?: (error: Error) => void;
}

/**
 * Streams a live GPS fix straight to `/api/v1/tracking/ping` so the Admin live map
 * updates within seconds instead of waiting for background batch sync.
 */
export async function streamLiveGpsSample(
  context: DriverGpsContext,
  sample: GpsPositionSample
): Promise<void> {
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
        driverId: context.driverId,
        driverSessionId: session.driverSessionId ?? undefined,
        deviceId: getOrCreateDeviceId(),
        vehicleId: context.vehicleId ?? undefined,
        manifestId: context.manifestId ?? undefined,
        gpsEnabled: true,
        latitude: sample.latitude,
        longitude: sample.longitude,
        ...(sample.speedKmh !== undefined ? { speedKmh: sample.speedKmh } : {}),
        ...(sample.heading !== undefined ? { heading: sample.heading } : {}),
        ...(sample.accuracyMeters !== undefined ? { accuracy: sample.accuracyMeters } : {}),
        recordedAt: sample.recordedAt,
        sourceMode: 'REALTIME',
      }),
    });
  } catch {
    // Offline breadcrumb backup already handles retry when connectivity returns
  }
}

export async function startDriverGpsTracker(
  params: StartDriverGpsTrackerParams
): Promise<GpsWatchHandle> {
  const intervalMs = params.intervalMs ?? 8000;

  const persistAndStream = (sample: GpsPositionSample) => {
    if (params.isOnline) {
      void streamLiveGpsSample(params, sample);
    }
    void recordOfflineGpsBreadcrumb({
      driverId: params.driverId,
      vehicleId: params.vehicleId,
      manifestId: params.manifestId,
      latitude: sample.latitude,
      longitude: sample.longitude,
      speedKmh: sample.speedKmh,
      heading: sample.heading,
      recordedAt: sample.recordedAt,
    })
      .then(() => {
        params.onSampleRecorded?.(sample);
      })
      .catch((err: unknown) => {
        params.onError?.(
          err instanceof Error
            ? err
            : new Error('Failed to record GPS breadcrumb')
        );
      });
  };

  // Immediate initial GPS fix on start (zero 20s startup delay)
  void getCurrentGpsPosition(12000)
    .then((initialSample) => persistAndStream(initialSample))
    .catch(() => {
      // Non-fatal: watchPosition below will deliver subsequent samples
    });

  return startGpsTrackingWatch(
    {
      minIntervalMs: intervalMs,
      enableHighAccuracy: true,
    },
    persistAndStream,
    params.onError
  );
}

/**
 * Stamps a single real GPS coordinate onto manifest creation, signing, or checkpoint events.
 */
export async function captureSingleManifestPoint(
  context: DriverGpsContext
): Promise<GpsPositionSample> {
  const sample = await getCurrentGpsPosition();
  void streamLiveGpsSample(context, sample);

  try {
    await recordOfflineGpsBreadcrumb({
      driverId: context.driverId,
      vehicleId: context.vehicleId,
      manifestId: context.manifestId,
      latitude: sample.latitude,
      longitude: sample.longitude,
      speedKmh: sample.speedKmh,
      heading: sample.heading,
      recordedAt: sample.recordedAt,
    });
  } catch {
    // Non-blocking: return captured GPS sample even if IndexedDB write fails
  }

  return sample;
}
