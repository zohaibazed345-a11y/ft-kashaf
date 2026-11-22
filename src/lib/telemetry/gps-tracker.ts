import {
  getCurrentGpsPosition,
  startGpsTrackingWatch,
  type GpsPositionSample,
  type GpsWatchHandle,
} from './gps-bridge';
import { recordOfflineGpsBreadcrumb } from '@/lib/offline/offline-store';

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

export async function startDriverGpsTracker(
  params: StartDriverGpsTrackerParams
): Promise<GpsWatchHandle> {
  const intervalMs = params.intervalMs ?? 20000;

  return startGpsTrackingWatch(
    {
      minIntervalMs: intervalMs,
      enableHighAccuracy: true,
    },
    (sample) => {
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
    },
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
