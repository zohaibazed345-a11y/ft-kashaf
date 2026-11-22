'use client';

import * as React from 'react';
import Link from 'next/link';
import { LogOut } from 'lucide-react';
import { useAuth } from '@/components/providers/auth-provider';
import { useLanguage } from '@/components/providers/language-provider';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import { SyncStatusBadge } from '@/components/ui/sync-status-badge';
import { clearOfflineWorkspaceForLogout } from '@/lib/offline/offline-store';

export interface AppHeaderProps {
  portalMode?: 'HOME' | 'ADMIN' | 'DRIVER';
}

export function AppHeader({ portalMode = 'HOME' }: AppHeaderProps) {
  const { t } = useLanguage();
  const { isAuthenticated, user, logout } = useAuth();
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const handleLogout = async () => {
    await clearOfflineWorkspaceForLogout();
    await logout();
  };

  return (
    <header className="sticky top-0 z-20 border-b-2 border-slate-200 bg-surface-pure/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-900 shadow-sm"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icons/icon-192.png"
              alt="FT International Services"
              className="h-12 w-12 object-cover"
            />
          </Link>
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-saudi-green">
              {t('brand.company')}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/"
                className="text-lg font-extrabold text-slate-deep hover:underline"
              >
                {t('brand.platform')}
              </Link>
              {portalMode !== 'HOME' && (
                <span className="rounded-md bg-slate-deep px-2 py-0.5 text-xs font-bold text-surface-pure">
                  {portalMode === 'ADMIN'
                    ? t('admin.portalTitle')
                    : t('wizard.title')}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {mounted && <SyncStatusBadge />}
          <LanguageSwitcher />
          {mounted && isAuthenticated && user && (
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex min-h-[56px] items-center gap-2 rounded-xl border-2 border-slate-300 bg-surface-pure px-4 py-2 text-sm font-bold text-slate-deep hover:bg-surface-muted"
            >
              <LogOut className="h-5 w-5 text-red-600" />
              <span className="hidden md:inline">{t('auth.signOut')}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
