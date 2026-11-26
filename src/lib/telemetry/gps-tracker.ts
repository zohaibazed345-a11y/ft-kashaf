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
 * Returns `true` when the server acknowledged the ping (`res.ok`), `false` otherwise.
 */
export async function streamLiveGpsSample(
  context: DriverGpsContext,
  sample: GpsPositionSample
): Promise<boolean> {
  const session = loadOfflineAuthSession();
  if (!session?.accessToken && !session?.driverSessionId) return false;
  try {
    const res = await fetch('/api/v1/tracking/ping', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(session.accessToken
          ? { Authorization: `Bearer ${session.accessToken}` }
          : {}),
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
    return res.ok;
  } catch {
    return false;
  }
}

export async function startDriverGpsTracker(
  params: StartDriverGpsTrackerParams
): Promise<GpsWatchHandle> {
  const intervalMs = params.intervalMs ?? 8000;
  let stopped = false;
  let lastPersistedAt = 0;

  const persistAndStream = async (sample: GpsPositionSample) => {
    if (stopped) return;
    const now = Date.now();
    // Prevent back-to-back duplicate emissions (e.g. initial fix + immediate watch callback)
    if (lastPersistedAt > 0 && now - lastPersistedAt < 1500) {
      return;
    }
    lastPersistedAt = now;

    if (params.isOnline) {
      const streamed = await streamLiveGpsSample(params, sample);
      if (streamed) {
        params.onSampleRecorded?.(sample);
        return;
      }
    }

    try {
      await recordOfflineGpsBreadcrumb({
        driverId: params.driverId,
        vehicleId: params.vehicleId,
        manifestId: params.manifestId,
        latitude: sample.latitude,
        longitude: sample.longitude,
        speedKmh: sample.speedKmh,
        heading: sample.heading,
        recordedAt: sample.recordedAt,
      });
      params.onSampleRecorded?.(sample);
    } catch (err: unknown) {
      params.onError?.(
        err instanceof Error
          ? err
          : new Error('Failed to record GPS breadcrumb')
      );
    }
  };

  // Immediate initial GPS fix on start (zero startup delay)
  void getCurrentGpsPosition(12000)
    .then((initialSample) => persistAndStream(initialSample))
    .catch(() => {
      // Non-fatal: watchPosition below will deliver subsequent samples
    });

  const handle = await startGpsTrackingWatch(
    {
      minIntervalMs: intervalMs,
      enableHighAccuracy: true,
    },
    (sample) => {
      void persistAndStream(sample);
    },
    params.onError
  );

  return {
    stop: async () => {
      stopped = true;
      await handle.stop();
    },
  };
}

/**
 * Stamps a single real GPS coordinate onto manifest creation, signing, or checkpoint events.
 */
export async function captureSingleManifestPoint(
  context: DriverGpsContext
): Promise<GpsPositionSample> {
  const sample = await getCurrentGpsPosition();
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  const streamed = isOnline ? await streamLiveGpsSample(context, sample) : false;

  if (!streamed) {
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
  }

  return sample;
}
