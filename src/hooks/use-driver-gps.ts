'use client';

import * as React from 'react';
import {
  getCurrentGpsPosition,
  requestGpsPermissions,
  type GpsPermissionStatus,
  type GpsPositionSample,
  type GpsWatchHandle,
} from '@/lib/telemetry/gps-bridge';
import {
  captureSingleManifestPoint,
  startDriverGpsTracker,
  type DriverGpsContext,
  type StartDriverGpsTrackerParams,
} from '@/lib/telemetry/gps-tracker';

export interface UseDriverGpsReturn {
  permissionStatus: GpsPermissionStatus;
  lastPosition: GpsPositionSample | null;
  isTracking: boolean;
  error: string | null;
  requestPermission: () => Promise<GpsPermissionStatus>;
  captureNow: (context?: DriverGpsContext) => Promise<GpsPositionSample | null>;
  startTracking: (
    params: Omit<StartDriverGpsTrackerParams, 'onSampleRecorded' | 'onError'>
  ) => Promise<void>;
  stopTracking: () => Promise<void>;
}

export function useDriverGps(): UseDriverGpsReturn {
  const [permissionStatus, setPermissionStatus] =
    React.useState<GpsPermissionStatus>('prompt');
  const [lastPosition, setLastPosition] =
    React.useState<GpsPositionSample | null>(null);
  const [isTracking, setIsTracking] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const watchRef = React.useRef<GpsWatchHandle | null>(null);

  const stopTracking = React.useCallback(async () => {
    if (watchRef.current) {
      try {
        await watchRef.current.stop();
      } finally {
        watchRef.current = null;
        setIsTracking(false);
      }
    }
  }, []);

  React.useEffect(() => {
    return () => {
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

      const perm = await requestGpsPermissions();
      setPermissionStatus(perm);
      if (perm === 'denied' || perm === 'unsupported') {
        setError('GPS permission denied or unsupported on this device.');
        return;
      }

      try {
        const handle = await startDriverGpsTracker({
          ...params,
          onSampleRecorded: (sample) => {
            setLastPosition(sample);
          },
          onError: (err) => {
            setError(err.message);
          },
        });
        watchRef.current = handle;
        setIsTracking(true);
      } catch (err: unknown) {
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
    lastPosition,
    isTracking,
    error,
    requestPermission,
    captureNow,
    startTracking,
    stopTracking,
  };
}
