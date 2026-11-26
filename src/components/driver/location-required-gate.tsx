'use client';

import * as React from 'react';
import { Capacitor } from '@capacitor/core';
import { BatteryCharging, MapPinOff, RefreshCw, Settings, ShieldAlert } from 'lucide-react';
import {
  checkDriverLocationGateState,
  isNativeBatteryOptimizationIgnored,
  openNativeLocationSettings,
  requestNativeUnrestrictedBattery,
  triggerEnableBackgroundLocation,
  type DriverLocationGateState,
} from '@/lib/telemetry/gps-bridge';
import { reportBlockedLocationHeartbeat } from '@/hooks/use-driver-gps';

export interface LocationRequiredGateProps {
  driverId: string;
  vehicleId?: string | null;
  externalBlocked?: boolean;
  onUnlocked?: () => void;
  children: React.ReactNode;
}

export function LocationRequiredGate({
  driverId,
  vehicleId,
  externalBlocked = false,
  onUnlocked,
  children,
}: LocationRequiredGateProps) {
  const [gateState, setGateState] = React.useState<DriverLocationGateState | 'CHECKING'>('CHECKING');
  const [initialVerified, setInitialVerified] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const [batteryRestricted, setBatteryRestricted] = React.useState(false);
  const [batteryDismissed, setBatteryDismissed] = React.useState(false);
  const unlockedOnceRef = React.useRef(false);
  const isNative = typeof window !== 'undefined' && Capacitor.isNativePlatform();

  const verifyLocation = React.useCallback(async () => {
    setChecking(true);
    try {
      const next = await checkDriverLocationGateState();
      if (next === 'GRANTED_ALWAYS') {
        unlockedOnceRef.current = true;
        setGateState('GRANTED_ALWAYS');
        setInitialVerified(true);
        onUnlocked?.();
        if (isNative) {
          const ignored = await isNativeBatteryOptimizationIgnored();
          setBatteryRestricted(!ignored);
        }
        return next;
      }

      // Once unlocked in this session on Web, ignore transient GPS_DISABLED (slow indoor fix);
      // ONLY re-block on genuine permission revocation (DENIED), FOREGROUND_ONLY, or native hardware GPS off.
      if (unlockedOnceRef.current && !isNative && next === 'GPS_DISABLED') {
        setInitialVerified(true);
        return 'GRANTED_ALWAYS' as DriverLocationGateState;
      }

      setGateState(next);
      setInitialVerified(true);
      void reportBlockedLocationHeartbeat(driverId, next, vehicleId);
      return next;
    } finally {
      setChecking(false);
    }
  }, [driverId, vehicleId, onUnlocked, isNative]);

  React.useEffect(() => {
    if (externalBlocked && gateState === 'GRANTED_ALWAYS') {
      void verifyLocation();
    }
  }, [externalBlocked, gateState, verifyLocation]);

  React.useEffect(() => {
    void verifyLocation();

    const intervalMs = gateState === 'GRANTED_ALWAYS' ? 30000 : 5000;
    const timer = window.setInterval(() => {
      void verifyLocation();
    }, intervalMs);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void verifyLocation();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [gateState, verifyLocation]);

  const handleEnableAction = async () => {
    const activeState: DriverLocationGateState =
      gateState === 'CHECKING' || gateState === 'GRANTED_ALWAYS' ? 'GPS_DISABLED' : gateState;
    await triggerEnableBackgroundLocation(activeState);
    window.setTimeout(() => {
      void verifyLocation();
    }, 800);
  };

  if (!initialVerified || gateState === 'CHECKING') {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <RefreshCw className="mx-auto h-8 w-8 animate-spin text-[#162657]" />
          <p className="mt-3 text-sm font-black text-[#162657]">
            Verifying GPS & Background Location...
          </p>
          <p className="mt-1 text-xs font-bold text-slate-500">
            جاري التحقق من الموقع • لوکیشن چیک کی جا رہی ہے
          </p>
        </div>
      </div>
    );
  }

  const isBlocked = gateState !== 'GRANTED_ALWAYS' || externalBlocked;

  if (!isBlocked) {
    return (
      <>
        {isNative && batteryRestricted && !batteryDismissed && (
          <div className="mx-auto mt-3 max-w-2xl px-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400 bg-amber-50 px-3.5 py-2.5 text-xs font-extrabold text-amber-950">
              <div className="flex min-w-0 items-center gap-2">
                <BatteryCharging className="h-4 w-4 shrink-0 text-amber-700" />
                <span className="truncate">
                  Allow Unrestricted Battery for uninterrupted background GPS
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void requestNativeUnrestrictedBattery().then(() => {
                      window.setTimeout(() => {
                        void isNativeBatteryOptimizationIgnored().then((ok) =>
                          setBatteryRestricted(!ok)
                        );
                      }, 1000);
                    });
                  }}
                  className="rounded-lg bg-[#F47C20] px-2.5 py-1 text-[11px] font-black text-white"
                >
                  Optimize Battery
                </button>
                <button
                  type="button"
                  onClick={() => setBatteryDismissed(true)}
                  className="rounded-lg px-2 py-1 text-[11px] font-bold text-amber-800"
                >
                  ✕
                </button>
              </div>
            </div>
          </div>
        )}
        {children}
      </>
    );
  }

  const effectiveState: DriverLocationGateState =
    gateState === 'GRANTED_ALWAYS' ? 'GPS_DISABLED' : gateState;

  const isBgOnlyMissing = effectiveState === 'FOREGROUND_ONLY';
  const isGpsOff = effectiveState === 'GPS_DISABLED';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#0F1B3D]/95 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-3xl border-2 border-red-500 bg-white p-6 text-center shadow-2xl">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-red-100 text-red-600">
          {isBgOnlyMissing ? (
            <ShieldAlert className="h-9 w-9" />
          ) : (
            <MapPinOff className="h-9 w-9" />
          )}
        </div>

        {/* Trilingual Mandatory Blocking Notice (EN + AR + UR) */}
        <h1 className="mt-4 text-lg font-black text-red-700">
          {isGpsOff
            ? 'Device GPS / Location is Turned Off'
            : isBgOnlyMissing
              ? 'Set Location to "Allow All the Time"'
              : 'Location Permission Required'}
        </h1>
        <p className="mt-1 text-base font-black text-[#162657]" dir="rtl">
          {isGpsOff
            ? 'خدمة الموقع (GPS) متوقفة — لوکیشن (GPS) بند ہے'
            : isBgOnlyMissing
              ? 'يرجى تفعيل الموقع "طوال الوقت" — لوکیشن کو "Allow all the time" پر سیٹ کریں'
              : 'مطلوب إذن الموقع للمتابعة — جاری رکھنے کے لیے لوکیشن کی اجازت ضروری ہے'}
        </p>

        <div className="mt-3 space-y-1.5 rounded-2xl bg-slate-50 p-3.5 text-xs font-semibold text-slate-700">
          <p>
            Active GPS & Background Location (&ldquo;Allow all the time&rdquo;) are mandatory for FT
            Kashaf fleet safety and TGA compliance. The app unlocks automatically once enabled.
          </p>
          <p dir="rtl" className="font-bold text-slate-800">
            يلزم تفعيل الـ GPS والموقع في الخلفية لسلامة الأسطول والامتثال. سيُفتح التطبيق تلقائياً فور التفعيل.
          </p>
          <p dir="rtl" className="font-bold text-slate-800">
            فلیٹ سیفٹی اور کَشَف قوانین کے لیے GPS اور بیک گراؤنڈ لوکیشن آن رکھنا لازمی ہے۔ آن ہوتے ہی ایپ خودکار طور پر کھل جائے گی۔
          </p>
        </div>

        <div className="mt-5 space-y-2.5">
          <button
            type="button"
            onClick={() => void handleEnableAction()}
            className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-[#F47C20] px-5 text-sm font-black text-white shadow-md hover:bg-[#D9650F]"
          >
            <Settings className="h-5 w-5" />
            <span>
              {isGpsOff
                ? 'Enable Device GPS / Location'
                : 'Enable / Grant Background Location'}
            </span>
          </button>

          {isNative && (
            <button
              type="button"
              onClick={() =>
                void openNativeLocationSettings(isGpsOff ? 'gps' : 'app')
              }
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-slate-300 bg-white px-5 text-xs font-extrabold text-slate-700"
            >
              <span>
                {isGpsOff
                  ? 'Open Phone GPS Settings • إعدادات GPS'
                  : 'Open App Settings ("Allow all the time") • إعدادات التطبيق'}
              </span>
            </button>
          )}

          <button
            type="button"
            disabled={checking}
            onClick={() => void verifyLocation()}
            className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[#162657] px-5 text-sm font-black text-white shadow-sm"
          >
            <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
            <span>I Turned It On — Check Again • چیک کریں</span>
          </button>
        </div>
      </div>
    </div>
  );
}
