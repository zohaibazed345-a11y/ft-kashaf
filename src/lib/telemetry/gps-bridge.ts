import { Capacitor } from '@capacitor/core';
import { Geolocation, type Position } from '@capacitor/geolocation';

export type GpsPermissionStatus =
  | 'granted'
  | 'denied'
  | 'prompt'
  | 'unsupported';

export type DriverLocationGateState =
  | 'GRANTED_ALWAYS'
  | 'FOREGROUND_ONLY'
  | 'DENIED'
  | 'GPS_DISABLED';

interface FtLocationNativePlugin {
  checkBackgroundLocationState?: () => Promise<{
    state: DriverLocationGateState;
    gpsEnabled: boolean;
    foregroundGranted: boolean;
    backgroundGranted: boolean;
  }>;
  isBatteryOptimizationIgnored?: () => Promise<{ ignored: boolean }>;
  requestIgnoreBatteryOptimizations?: () => Promise<void>;
  requestBackgroundPermissions?: () => Promise<void>;
  openLocationSettings?: (opts: { mode: 'gps' | 'app' }) => Promise<void>;
  startTracking?: (cfg: Record<string, string>) => Promise<void>;
  stopTracking?: () => Promise<void>;
}

function getFtNativeLocationPlugin(): FtLocationNativePlugin | null {
  if (!Capacitor.isNativePlatform()) return null;
  const plugins = (Capacitor as unknown as { Plugins?: { FtLocationService?: FtLocationNativePlugin } })
    .Plugins;
  return plugins?.FtLocationService ?? null;
}

export async function isNativeBatteryOptimizationIgnored(): Promise<boolean> {
  const ftPlugin = getFtNativeLocationPlugin();
  if (!ftPlugin?.isBatteryOptimizationIgnored) return true;
  try {
    const res = await ftPlugin.isBatteryOptimizationIgnored();
    return Boolean(res?.ignored);
  } catch {
    return true;
  }
}

export async function requestNativeUnrestrictedBattery(): Promise<void> {
  const ftPlugin = getFtNativeLocationPlugin();
  if (ftPlugin?.requestIgnoreBatteryOptimizations) {
    await ftPlugin.requestIgnoreBatteryOptimizations();
  }
}

/**
 * Evaluates exact GPS hardware + Foreground + Background ("Allow all the time") permission state.
 * Uses cached recent fixes (30s) and balanced-accuracy fallback so a slow satellite fix timeout
 * never falsely triggers GPS_DISABLED when permissions are already granted.
 */
export async function checkDriverLocationGateState(): Promise<DriverLocationGateState> {
  if (Capacitor.isNativePlatform()) {
    const ftPlugin = getFtNativeLocationPlugin();
    if (ftPlugin?.checkBackgroundLocationState) {
      try {
        const res = await ftPlugin.checkBackgroundLocationState();
        if (res?.state) return res.state;
      } catch {
        // Fall through to Capacitor Geolocation fallback
      }
    }

    try {
      const perms = await Geolocation.checkPermissions();
      const fgGranted =
        perms.location === 'granted' || perms.coarseLocation === 'granted';
      if (!fgGranted) return 'DENIED';
      try {
        await Geolocation.getCurrentPosition({
          enableHighAccuracy: true,
          timeout: 12000,
          maximumAge: 30000,
        });
      } catch {
        await Geolocation.getCurrentPosition({
          enableHighAccuracy: false,
          timeout: 10000,
          maximumAge: 60000,
        });
      }
      // Native fallback cannot confirm ACCESS_BACKGROUND_LOCATION -> strictly require FOREGROUND_ONLY gate
      return 'FOREGROUND_ONLY';
    } catch {
      return 'GPS_DISABLED';
    }
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return 'GPS_DISABLED';
  }

  let webPermState: PermissionState | 'unknown' = 'unknown';
  if (navigator.permissions && typeof navigator.permissions.query === 'function') {
    try {
      const perm = await navigator.permissions.query({ name: 'geolocation' });
      webPermState = perm.state;
      if (perm.state === 'denied') return 'DENIED';
    } catch {
      // Ignore Permissions API quirks on mobile WebViews/Safari
    }
  }

  const probeWebPosition = (
    enableHighAccuracy: boolean,
    timeout: number,
    maximumAge: number
  ): Promise<{ ok: true } | { ok: false; code: number }> =>
    new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        () => resolve({ ok: true }),
        (err) => resolve({ ok: false, code: err.code }),
        { enableHighAccuracy, timeout, maximumAge }
      );
    });

  // 1st probe: high accuracy allowing 30s cached fix & 12s timeout
  const highRes = await probeWebPosition(true, 12000, 30000);
  if (highRes.ok) return 'GRANTED_ALWAYS';
  if (highRes.code === 1) return 'DENIED';

  // 2nd probe: balanced/network accuracy fallback before ever treating as GPS_DISABLED
  const lowRes = await probeWebPosition(false, 10000, 60000);
  if (lowRes.ok) return 'GRANTED_ALWAYS';
  if (lowRes.code === 1) return 'DENIED';

  // If browser permission is already explicitly granted and the failure was only a slow fix timeout (code 3), do NOT falsely block
  if (webPermState === 'granted' && lowRes.code === 3) {
    return 'GRANTED_ALWAYS';
  }

  return 'GPS_DISABLED';
}

/**
 * Triggers the native permission dialog or opens Android App / Device Location Settings.
 */
export async function triggerEnableBackgroundLocation(
  currentState: DriverLocationGateState
): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const ftPlugin = getFtNativeLocationPlugin();
    if (currentState === 'GPS_DISABLED') {
      if (ftPlugin?.openLocationSettings) {
        await ftPlugin.openLocationSettings({ mode: 'gps' });
        return;
      }
    }
    if (currentState === 'DENIED') {
      try {
        await Geolocation.requestPermissions();
      } catch {
        // Ignore and fall back to native plugin / settings
      }
      if (ftPlugin?.requestBackgroundPermissions) {
        await ftPlugin.requestBackgroundPermissions();
        return;
      }
      if (ftPlugin?.openLocationSettings) {
        await ftPlugin.openLocationSettings({ mode: 'app' });
      }
      return;
    }
    if (currentState === 'FOREGROUND_ONLY') {
      if (ftPlugin?.requestBackgroundPermissions) {
        await ftPlugin.requestBackgroundPermissions();
      } else if (ftPlugin?.openLocationSettings) {
        await ftPlugin.openLocationSettings({ mode: 'app' });
      }
      return;
    }
    return;
  }

  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    await new Promise<void>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        () => resolve(),
        () => resolve(),
        { enableHighAccuracy: true, timeout: 7000, maximumAge: 0 }
      );
    });
  }
}

export async function openNativeLocationSettings(mode: 'gps' | 'app'): Promise<void> {
  const ftPlugin = getFtNativeLocationPlugin();
  if (ftPlugin?.openLocationSettings) {
    await ftPlugin.openLocationSettings({ mode });
  }
}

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
  timeoutMs: number = 12000
): Promise<GpsPositionSample> {
  if (Capacitor.isNativePlatform()) {
    try {
      const position = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 30000,
      });
      return normalizePosition(position);
    } catch {
      const fallbackPos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 60000,
      });
      return normalizePosition(fallbackPos);
    }
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('Geolocation hardware is not available in this runtime.');
  }

  const readWeb = (enableHighAccuracy: boolean, timeout: number, maximumAge: number) =>
    new Promise<GpsPositionSample>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve(normalizePosition(pos)),
        (err) => reject(err),
        { enableHighAccuracy, timeout, maximumAge }
      );
    });

  try {
    return await readWeb(true, timeoutMs, 30000);
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && (err as { code: number }).code === 1) {
      throw new Error('Location permission denied');
    }
    try {
      return await readWeb(false, 10000, 60000);
    } catch (fallbackErr: unknown) {
      throw new Error(
        fallbackErr instanceof Error ? fallbackErr.message : 'Failed to acquire GPS fix'
      );
    }
  }
}

export async function startGpsTrackingWatch(
  options: GpsWatchOptions,
  onSample: (sample: GpsPositionSample) => void,
  onError?: (error: Error) => void
): Promise<GpsWatchHandle> {
  const minIntervalMs = options.minIntervalMs ?? 8000;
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
          const msg = err.message || 'Native GPS watch error';
          if (msg.toLowerCase().includes('timeout')) return;
          onError?.(new Error(msg));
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
    (err) => {
      // Ignore slow satellite fix timeouts (err.code === 3) so live tracking keeps running cleanly
      if (err.code === 3) return;
      onError?.(new Error(err.message || 'Browser GPS watch error'));
    },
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
