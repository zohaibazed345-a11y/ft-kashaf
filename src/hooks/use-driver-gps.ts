'use client';

import * as React from 'react';
import {
  checkDriverLocationGateState,
  getCurrentGpsPosition,
  requestGpsPermissions,
  type DriverLocationGateState,
  type GpsPermissionStatus,
  type GpsPositionSample,
  type GpsWatchHandle,
} from '@/lib/telemetry/gps-bridge';
import { getOrCreateDeviceId, loadOfflineAuthSession } from '@/lib/offline/auth-session';
import {
  captureSingleManifestPoint,
  startDriverGpsTracker,
  type DriverGpsContext,
  type StartDriverGpsTrackerParams,
} from '@/lib/telemetry/gps-tracker';

export interface UseDriverGpsReturn {
  permissionStatus: GpsPermissionStatus;
  gateState: DriverLocationGateState | 'CHECKING';
  isCheckingGate: boolean;
  lastPosition: GpsPositionSample | null;
  isTracking: boolean;
  error: string | null;
  requestPermission: () => Promise<GpsPermissionStatus>;
  recheckGateState: (driverId?: string, vehicleId?: string | null) => Promise<DriverLocationGateState>;
  captureNow: (context?: DriverGpsContext) => Promise<GpsPositionSample | null>;
  startTracking: (
    params: Omit<StartDriverGpsTrackerParams, 'onSampleRecorded' | 'onError'>
  ) => Promise<void>;
  stopTracking: () => Promise<void>;
}

export async function reportBlockedLocationHeartbeat(
  driverId: string,
  state: DriverLocationGateState,
  vehicleId?: string | null
): Promise<void> {
  if (!driverId || state === 'GRANTED_ALWAYS') return;
  const session = loadOfflineAuthSession();
  if (!session?.accessToken && !session?.driverSessionId) return;
  const gpsErrorReason =
    state === 'GPS_DISABLED' ? 'LOCATION_OFF' : 'PERMISSION_REVOKED';
  try {
    await fetch('/api/v1/telemetry/heartbeat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(session.accessToken ? { Authorization: `Bearer ${session.accessToken}` } : {}),
      },
      body: JSON.stringify({
        driverId,
        driverSessionId: session.driverSessionId ?? undefined,
        deviceId: getOrCreateDeviceId(),
        vehicleId: vehicleId ?? undefined,
        gpsEnabled: false,
        gpsErrorReason,
        recordedAt: Date.now(),
      }),
    });
  } catch {
    // Ignore transient offline errors
  }
}

export function useDriverGps(): UseDriverGpsReturn {
  const [permissionStatus, setPermissionStatus] =
    React.useState<GpsPermissionStatus>('prompt');
  const [gateState, setGateState] =
    React.useState<DriverLocationGateState | 'CHECKING'>('CHECKING');
  const [isCheckingGate, setIsCheckingGate] = React.useState(true);
  const [lastPosition, setLastPosition] =
    React.useState<GpsPositionSample | null>(null);
  const [isTracking, setIsTracking] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const watchRef = React.useRef<GpsWatchHandle | null>(null);
  const startSeqRef = React.useRef(0);
  const unlockedOnceRef = React.useRef(false);

  const recheckGateState = React.useCallback(
    async (driverId?: string, vehicleId?: string | null) => {
      setIsCheckingGate(true);
      try {
        const next = await checkDriverLocationGateState();
        if (next === 'GRANTED_ALWAYS') {
          unlockedOnceRef.current = true;
        }
        setGateState(next);
        if (next !== 'GRANTED_ALWAYS' && driverId) {
          void reportBlockedLocationHeartbeat(driverId, next, vehicleId);
        }
        return next;
      } finally {
        setIsCheckingGate(false);
      }
    },
    []
  );

  React.useEffect(() => {
    void recheckGateState();
  }, [recheckGateState]);

  const stopTracking = React.useCallback(async () => {
    startSeqRef.current += 1;
    if (watchRef.current) {
      const active = watchRef.current;
      watchRef.current = null;
      try {
        await active.stop();
      } finally {
        setIsTracking(false);
      }
    } else {
      setIsTracking(false);
    }
  }, []);

  React.useEffect(() => {
    return () => {
      startSeqRef.current += 1;
      if (watchRef.current) {
        void watchRef.current.stop();
        watchRef.current = null;
      }
    };
  }, []);

  const requestPermission = React.useCallback(async () => {
    const status = await requestGpsPermissions();
    setPermissionStatus(status);
    return status;
  }, []);

  const captureNow = React.useCallback(
    async (context?: DriverGpsContext): Promise<GpsPositionSample | null> => {
      setError(null);
      try {
        const sample = context
          ? await captureSingleManifestPoint(context)
          : await getCurrentGpsPosition();
        setLastPosition(sample);
        setPermissionStatus('granted');
        return sample;
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : 'Unable to capture GPS location';
        setError(msg);
        return null;
      }
    },
    []
  );

  const startTracking = React.useCallback(
    async (
      params: Omit<StartDriverGpsTrackerParams, 'onSampleRecorded' | 'onError'>
    ) => {
      setError(null);
      await stopTracking();
      const seq = ++startSeqRef.current;

      const perm = await requestGpsPermissions();
      if (seq !== startSeqRef.current) return;
      setPermissionStatus(perm);
      if (perm === 'denied' || perm === 'unsupported') {
        setError('GPS permission denied or unsupported on this device.');
        return;
      }

      try {
        const handle = await startDriverGpsTracker({
          intervalMs: 8000,
          ...params,
          onSampleRecorded: (sample) => {
            setLastPosition(sample);
          },
          onError: (err) => {
            setError(err.message);
          },
        });
        if (seq !== startSeqRef.current) {
          await handle.stop();
          return;
        }
        watchRef.current = handle;
        setIsTracking(true);
      } catch (err: unknown) {
        if (seq !== startSeqRef.current) return;
        setError(
          err instanceof Error ? err.message : 'Failed to start GPS tracking'
        );
        setIsTracking(false);
      }
    },
    [stopTracking]
  );

  return {
    permissionStatus,
    gateState,
    isCheckingGate,
    lastPosition,
    isTracking,
    error,
    requestPermission,
    recheckGateState,
    captureNow,
    startTracking,
    stopTracking,
  };
}
