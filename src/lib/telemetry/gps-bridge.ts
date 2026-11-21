import { Capacitor } from '@capacitor/core';
import { Geolocation, type Position } from '@capacitor/geolocation';

export type GpsPermissionStatus =
  | 'granted'
  | 'denied'
  | 'prompt'
  | 'unsupported';

export interface GpsPositionSample {
  latitude: number;
  longitude: number;
  speedKmh?: number;
  heading?: number;
  accuracyMeters?: number;
  recordedAt: number;
}

export interface GpsWatchOptions {
  minIntervalMs?: number;
  enableHighAccuracy?: boolean;
  timeoutMs?: number;
}

export interface GpsWatchHandle {
  stop: () => Promise<void>;
}

function convertMetersPerSecToKmh(speedMs: number | null | undefined): number | undefined {
  if (typeof speedMs !== 'number' || Number.isNaN(speedMs) || speedMs < 0) {
    return undefined;
  }
  return Math.round(speedMs * 3.6 * 100) / 100;
}

function normalizePosition(pos: Position | GeolocationPosition): GpsPositionSample {
  const { coords, timestamp } = pos;
  return {
    latitude: coords.latitude,
    longitude: coords.longitude,
    speedKmh: convertMetersPerSecToKmh(coords.speed),
    heading:
      typeof coords.heading === 'number' && !Number.isNaN(coords.heading)
        ? Math.round(coords.heading * 100) / 100
        : undefined,
    accuracyMeters:
      typeof coords.accuracy === 'number' && !Number.isNaN(coords.accuracy)
        ? Math.round(coords.accuracy * 100) / 100
        : undefined,
    recordedAt: timestamp || Date.now(),
  };
}

export async function requestGpsPermissions(): Promise<GpsPermissionStatus> {
  if (Capacitor.isNativePlatform()) {
    try {
      const current = await Geolocation.checkPermissions();
      if (current.location === 'granted' || current.coarseLocation === 'granted') {
        return 'granted';
      }
      const requested = await Geolocation.requestPermissions();
      if (
        requested.location === 'granted' ||
        requested.coarseLocation === 'granted'
      ) {
        return 'granted';
      }
      if (requested.location === 'denied') {
        return 'denied';
      }
      return 'prompt';
    } catch {
      return 'denied';
    }
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return 'unsupported';
  }

  if (navigator.permissions && typeof navigator.permissions.query === 'function') {
    try {
      const status = await navigator.permissions.query({
        name: 'geolocation',
      });
      if (status.state === 'granted') return 'granted';
      if (status.state === 'denied') return 'denied';
      return 'prompt';
    } catch {
      return 'prompt';
    }
  }

  return 'prompt';
}

export async function getCurrentGpsPosition(
  timeoutMs: number = 10000
): Promise<GpsPositionSample> {
  if (Capacitor.isNativePlatform()) {
    const position = await Geolocation.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: timeoutMs,
    });
    return normalizePosition(position);
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('Geolocation hardware is not available in this runtime.');
  }

  return new Promise<GpsPositionSample>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(normalizePosition(pos)),
      (err) => reject(new Error(err.message || 'Failed to acquire GPS fix')),
      {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 0,
      }
    );
  });
}

export async function startGpsTrackingWatch(
  options: GpsWatchOptions,
  onSample: (sample: GpsPositionSample) => void,
  onError?: (error: Error) => void
): Promise<GpsWatchHandle> {
  const minIntervalMs = options.minIntervalMs ?? 15000;
  const enableHighAccuracy = options.enableHighAccuracy ?? true;
  const timeoutMs = options.timeoutMs ?? 15000;
  let lastEmittedAt = 0;

  const emitIfDue = (sample: GpsPositionSample) => {
    const now = Date.now();
    if (now - lastEmittedAt >= minIntervalMs) {
      lastEmittedAt = now;
      onSample(sample);
    }
  };

  if (Capacitor.isNativePlatform()) {
    const watchId = await Geolocation.watchPosition(
      {
        enableHighAccuracy,
        timeout: timeoutMs,
      },
      (position, err) => {
        if (err) {
          onError?.(new Error(err.message || 'Native GPS watch error'));
          return;
        }
        if (position) {
          emitIfDue(normalizePosition(position));
        }
      }
    );

    return {
      stop: async () => {
        await Geolocation.clearWatch({ id: watchId });
      },
    };
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('Geolocation hardware is not available in this runtime.');
  }

  const webWatchId = navigator.geolocation.watchPosition(
    (pos) => emitIfDue(normalizePosition(pos)),
    (err) => onError?.(new Error(err.message || 'Browser GPS watch error')),
    {
      enableHighAccuracy,
      timeout: timeoutMs,
      maximumAge: 5000,
    }
  );

  return {
    stop: async () => {
      navigator.geolocation.clearWatch(webWatchId);
    },
  };
}
