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
    <header className="sticky top-0 z-20 border-b-2 border-[#162657]/15 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#162657] shadow-sm"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icons/icon-192.png"
              alt="FT International Services"
              className="h-12 w-12 object-cover"
            />
          </Link>
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#F47C20]">
              {t('brand.company')}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/dashboard"
                className="text-lg font-extrabold text-[#162657] hover:text-[#263C83] hover:underline"
              >
                {t('brand.platform')}
              </Link>
              {portalMode !== 'HOME' && (
                <span className="rounded-md bg-[#162657] px-2 py-0.5 text-xs font-bold text-white">
                  {t('admin.portalTitle')}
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
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border-2 border-[#162657] bg-white px-4 py-2 text-sm font-bold text-[#162657] transition-colors hover:bg-[#162657] hover:text-white"
            >
              <LogOut className="h-5 w-5 text-[#F47C20]" />
              <span className="hidden md:inline">{t('auth.signOut')}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
