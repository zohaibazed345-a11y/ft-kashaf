'use client';

import * as React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useLanguage } from '@/components/providers/language-provider';

const WEB_VERSION_KEY = 'ft_kashaf_web_version_v1';
const JUST_UPDATED_KEY = 'ft_kashaf_just_updated_v1';

export function OtaUpdater() {
  const { locale } = useLanguage();
  const [showUpdatedToast, setShowUpdatedToast] = React.useState(false);

  React.useEffect(() => {
    try {
      if (window.sessionStorage.getItem(JUST_UPDATED_KEY) === '1') {
        window.sessionStorage.removeItem(JUST_UPDATED_KEY);
        setShowUpdatedToast(true);
        const t = window.setTimeout(() => setShowUpdatedToast(false), 4000);
        return () => window.clearTimeout(t);
      }
    } catch {
      // ignore
    }
  }, []);

  React.useEffect(() => {
    let checking = false;

    const checkVersion = async () => {
      if (checking) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      checking = true;
      try {
        const current = window.localStorage.getItem(WEB_VERSION_KEY);
        const query = current
          ? `?current=${encodeURIComponent(current)}&t=${Date.now()}`
          : `?t=${Date.now()}`;
        const res = await fetch(`/api/v1/ota/manifest${query}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          webVersion?: string;
          forceReload?: boolean;
        };
        const latest = data.webVersion?.trim();
        if (!latest) return;

        if (!current) {
          window.localStorage.setItem(WEB_VERSION_KEY, latest);
          return;
        }

        if (current !== latest || data.forceReload) {
          window.localStorage.setItem(WEB_VERSION_KEY, latest);
          try {
            window.sessionStorage.setItem(JUST_UPDATED_KEY, '1');
          } catch {
            // ignore
          }

          // Bounded 2s timeout on cache/SW cleanup so reload is never blocked
          const cleanup = (async () => {
            if (typeof caches !== 'undefined') {
              const keys = await caches.keys();
              await Promise.all(keys.map((k) => caches.delete(k)));
            }
            if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
              const regs = await navigator.serviceWorker.getRegistrations();
              await Promise.all(regs.map((r) => r.update().catch(() => {})));
            }
          })();
          await Promise.race([
            cleanup.catch(() => {}),
            new Promise((resolve) => window.setTimeout(resolve, 2000)),
          ]);

          window.location.reload();
        }
      } catch {
        // Offline or transient error — keep running smoothly
      } finally {
        checking = false;
      }
    };

    void checkVersion();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkVersion();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  if (!showUpdatedToast) return null;

  const message =
    locale === 'ar-SA'
      ? 'تم تحديث التطبيق إلى أحدث إصدار'
      : locale === 'ur-PK'
        ? 'ایپ نئے ورژن پر اپڈیٹ ہو گئی ہے'
        : 'App updated to latest version';

  return (
    <div
      role="status"
      className="ft-pop-in fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-2xl bg-[#162657] px-4 py-2.5 text-xs font-extrabold text-white shadow-lg ring-2 ring-[#F47C20]"
    >
      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#F47C20]" />
      <span>{message}</span>
    </div>
  );
}
