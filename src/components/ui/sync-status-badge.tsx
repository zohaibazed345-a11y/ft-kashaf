'use client';

import * as React from 'react';
import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useOfflineStatus } from '@/hooks/use-offline-status';
import { useLanguage } from '@/components/providers/language-provider';
import { runTwoWaySync } from '@/lib/offline/sync-engine';
import { cn } from '@/lib/utils';

export interface SyncStatusBadgeProps {
  className?: string;
}

export function SyncStatusBadge({ className }: SyncStatusBadgeProps) {
  const { isOnline, pendingOutboxCount } = useOfflineStatus();
  const { t } = useLanguage();
  const [syncing, setSyncing] = React.useState(false);

  const handleManualSync = async () => {
    if (!isOnline || syncing) return;
    setSyncing(true);
    try {
      await runTwoWaySync();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className={cn('inline-flex items-center gap-2', className)}>
      <span
        className={cn(
          'inline-flex min-h-[44px] items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-extrabold',
          isOnline
            ? 'bg-saudi-green-light text-saudi-green-dark border border-saudi-green'
            : 'bg-offline-amber text-surface-pure'
        )}
      >
        {isOnline ? (
          <Wifi className="h-4 w-4 shrink-0" />
        ) : (
          <WifiOff className="h-4 w-4 shrink-0" />
        )}
        <span>{isOnline ? t('status.online') : t('status.offlineMode')}</span>
        {pendingOutboxCount > 0 && (
          <span className="rounded-full bg-slate-deep px-2 py-0.5 text-[11px] text-surface-pure">
            {pendingOutboxCount}
          </span>
        )}
      </span>

      {isOnline && (
        <button
          type="button"
          onClick={() => void handleManualSync()}
          disabled={syncing}
          aria-label={t('status.syncNow')}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border-2 border-slate-deep bg-surface-pure px-3 py-1.5 text-xs font-bold text-slate-deep hover:bg-surface-muted disabled:opacity-50"
        >
          <RefreshCw
            className={cn('h-4 w-4', syncing && 'animate-spin')}
          />
          <span className="hidden sm:inline">{t('status.syncNow')}</span>
        </button>
      )}
    </div>
  );
}
