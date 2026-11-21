'use client';

import * as React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Network } from '@capacitor/network';
import { offlineDb } from '@/lib/offline/dexie';

export interface OfflineStatusState {
  isOnline: boolean;
  pendingOutboxCount: number;
  unsyncedBreadcrumbsCount: number;
  localManifestCount: number;
}

export function useOfflineStatus(): OfflineStatusState {
  const [isOnline, setIsOnline] = React.useState<boolean>(() => {
    if (typeof navigator !== 'undefined') {
      return navigator.onLine;
    }
    return true;
  });

  React.useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    let removeCapListener: (() => Promise<void>) | null = null;

    void Network.getStatus()
      .then((status) => {
        setIsOnline(status.connected);
      })
      .catch(() => {
        // Fallback to browser navigator.onLine
      });

    void Network.addListener('networkStatusChange', (status) => {
      setIsOnline(status.connected);
    })
      .then((handle) => {
        removeCapListener = () => handle.remove();
      })
      .catch(() => {
        // Not running in native Capacitor runtime
      });

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (removeCapListener) {
        void removeCapListener();
      }
    };
  }, []);

  const pendingOutboxCount =
    useLiveQuery(() => offlineDb.sync_outbox_queue.count(), []) ?? 0;

  const unsyncedBreadcrumbsCount =
    useLiveQuery(
      () => offlineDb.gps_breadcrumbs.where('synced').equals(0).count(),
      []
    ) ?? 0;

  const localManifestCount =
    useLiveQuery(() => offlineDb.manifest_store.count(), []) ?? 0;

  return {
    isOnline,
    pendingOutboxCount,
    unsyncedBreadcrumbsCount,
    localManifestCount,
  };
}
