'use client';

import * as React from 'react';
import { Crosshair, MapPin, Navigation, Square } from 'lucide-react';
import { useDriverGps } from '@/hooks/use-driver-gps';
import { useOfflineStatus } from '@/hooks/use-offline-status';
import { useAuth } from '@/components/providers/auth-provider';
import { useLanguage } from '@/components/providers/language-provider';
import { Button } from '@/components/ui/button';
import { formatSpeedKmh } from '@/lib/i18n/formatters';
import type { GpsStamp } from '@/lib/driver/wizard-draft';

export interface LiveGpsBarProps {
  manifestId?: string;
  vehicleId?: string;
  onGpsCaptured?: (stamp: GpsStamp) => void;
}

export function LiveGpsBar({
  manifestId,
  vehicleId,
  onGpsCaptured,
}: LiveGpsBarProps) {
  const { user } = useAuth();
  const { isOnline } = useOfflineStatus();
  const { locale, isRtl, t } = useLanguage();
  const {
    permissionStatus,
    lastPosition,
    isTracking,
    error,
    requestPermission,
    captureNow,
    startTracking,
    stopTracking,
  } = useDriverGps();

  const driverId = user?.driverId ?? user?.userId ?? '';

  const trackingLabel = !isTracking
    ? t('gps.OFFLINE')
    : (lastPosition?.speedKmh ?? 0) > 3
      ? t('gps.MOVING')
      : t('gps.IDLE');

  const handleCapture = async () => {
    const sample = await captureNow(
      driverId ? { driverId, vehicleId: vehicleId || undefined, manifestId } : undefined
    );
    if (sample && onGpsCaptured) {
      onGpsCaptured({
        latitude: sample.latitude,
        longitude: sample.longitude,
        recordedAt: sample.recordedAt,
      });
    }
  };

  const handleToggleTracking = async () => {
    if (isTracking) {
      await stopTracking();
      return;
    }
    if (!driverId) return;
    await startTracking({
      driverId,
      vehicleId: vehicleId || undefined,
      manifestId,
      intervalMs: 20000,
      isOnline,
    });
  };

  return (
    <section className="rounded-2xl border-2 border-slate-200 bg-surface-muted p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-saudi-green text-surface-pure">
            <MapPin className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-extrabold text-slate-deep">
                {isRtl ? 'حالة نظام تحديد المواقع (GPS)' : 'Live GPS Telemetry'}
              </span>
              <span className="rounded-full bg-slate-deep px-2.5 py-0.5 text-xs font-bold text-surface-pure">
                {trackingLabel}
              </span>
            </div>
            {lastPosition ? (
              <p className="mt-0.5 text-xs font-bold text-slate-600" dir="ltr">
                {lastPosition.latitude.toFixed(5)}, {lastPosition.longitude.toFixed(5)} •{' '}
                {formatSpeedKmh(lastPosition.speedKmh, locale)}
              </p>
            ) : (
              <p className="mt-0.5 text-xs font-semibold text-slate-500">
                {permissionStatus === 'denied'
                  ? t('gps.permissionDenied')
                  : isRtl
                    ? 'اضغط لتحديد الموقع الحالي أو بدء تتبع الرحلة'
                    : 'Tap to capture coordinates or start trip tracking'}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {permissionStatus !== 'granted' && (
            <Button
              type="button"
              variant="outline"
              onClick={() => void requestPermission()}
            >
              {isRtl ? 'تفعيل الموقع' : 'Grant GPS'}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleCapture()}
          >
            <Crosshair className="h-5 w-5 text-saudi-green" />
            <span>{isRtl ? 'تثبيت الموقع' : 'Capture GPS'}</span>
          </Button>
          <Button
            type="button"
            variant={isTracking ? 'warning' : 'primary'}
            onClick={() => void handleToggleTracking()}
          >
            {isTracking ? (
              <Square className="h-5 w-5" />
            ) : (
              <Navigation className="h-5 w-5" />
            )}
            <span>
              {isTracking
                ? isRtl
                  ? 'إيقاف التتبع'
                  : 'Stop Trip'
                : isRtl
                  ? 'بدء التتبع'
                  : 'Start Trip'}
            </span>
          </Button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-red-500 bg-red-50 px-3 py-2 text-xs font-bold text-red-700"
        >
          {error}
        </p>
      )}
    </section>
  );
}
