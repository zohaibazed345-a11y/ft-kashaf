import { Network } from '@capacitor/network';
import { loadOfflineAuthSession } from './auth-session';
import { offlineDb } from './dexie';
import { cacheMasterData } from './offline-store';
import {
  getPendingOutboxBatch,
  markOutboxItemFailed,
  markOutboxItemsSynced,
} from './sync-queue';

const LAST_SYNC_STORAGE_KEY = 'ft_kashaf_last_sync_at';

let isSyncInProgress = false;

export interface SyncRunResult {
  skipped: boolean;
  pushedCount: number;
  pulledManifestsCount: number;
  serverTimestamp?: string;
  error?: string;
}

function getAuthHeaders(): HeadersInit {
  const session = loadOfflineAuthSession();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (session?.accessToken) {
    headers.Authorization = `Bearer ${session.accessToken}`;
  }
  return headers;
}

export async function runTwoWaySync(): Promise<SyncRunResult> {
  if (isSyncInProgress) {
    return { skipped: true, pushedCount: 0, pulledManifestsCount: 0 };
  }

  isSyncInProgress = true;
  let pushedCount = 0;
  let pulledManifestsCount = 0;

  try {
    const batch = await getPendingOutboxBatch(20);
    const validBatch = batch.filter(
      (item): item is typeof item & { id: number } => typeof item.id === 'number'
    );

    if (validBatch.length > 0) {
      const pushRes = await fetch('/api/v1/sync/push', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ items: validBatch }),
      });

      if (!pushRes.ok) {
        const msg = `Push failed with HTTP ${pushRes.status}`;
        await Promise.all(
          validBatch.map((item) => markOutboxItemFailed(item.id, msg))
        );
        return {
          skipped: false,
          pushedCount: 0,
          pulledManifestsCount: 0,
          error: msg,
        };
      }

      const pushData = (await pushRes.json()) as {
        processedIds?: number[];
      };

      const processedIds = pushData.processedIds ?? [];
      await markOutboxItemsSynced(processedIds);
      pushedCount = processedIds.length;
    }

    // Pull delta updates
    const sinceTimestamp =
      typeof window !== 'undefined'
        ? window.localStorage.getItem(LAST_SYNC_STORAGE_KEY)
        : null;

    const pullUrl = sinceTimestamp
      ? `/api/v1/sync/pull?since_timestamp=${encodeURIComponent(sinceTimestamp)}`
      : '/api/v1/sync/pull';

    const pullRes = await fetch(pullUrl, {
      method: 'GET',
      headers: getAuthHeaders(),
    });

    if (!pullRes.ok) {
      return {
        skipped: false,
        pushedCount,
        pulledManifestsCount: 0,
        error: `Pull failed with HTTP ${pullRes.status}`,
      };
    }

    const pullData = (await pullRes.json()) as {
      serverTimestamp?: string;
      companies?: unknown[];
      vehicles?: unknown[];
      drivers?: unknown[];
      manifests?: Array<{
        id: string;
        manifestNumber: string;
        driverId: string;
        vehicleId: string;
        status: string;
        sha256Hash?: string | null;
        pdfBlobUrl?: string | null;
        signatureBlobUrl?: string | null;
        updatedAt?: string;
        createdAt?: string;
        [key: string]: unknown;
      }>;
    };

    if (pullData.companies) {
      await cacheMasterData('companies', pullData.companies);
    }
    if (pullData.vehicles) {
      await cacheMasterData('vehicles', pullData.vehicles);
    }
    if (pullData.drivers) {
      await cacheMasterData('drivers', pullData.drivers);
    }

    if (Array.isArray(pullData.manifests) && pullData.manifests.length > 0) {
      const now = Date.now();
      await offlineDb.manifest_store.bulkPut(
        pullData.manifests.map((mf) => ({
          id: mf.id,
          manifestNumber: mf.manifestNumber,
          driverId: mf.driverId,
          vehicleId: mf.vehicleId,
          status: mf.status,
          syncStatus: 'SYNCED' as const,
          payload: mf,
          sha256Hash: mf.sha256Hash ?? undefined,
          pdfBlobUrl: mf.pdfBlobUrl ?? undefined,
          signatureBlobUrl: mf.signatureBlobUrl ?? undefined,
          updatedAt: mf.updatedAt ? Date.parse(mf.updatedAt) : now,
          createdAt: mf.createdAt ? Date.parse(mf.createdAt) : now,
        }))
      );
      pulledManifestsCount = pullData.manifests.length;
    }

    if (pullData.serverTimestamp && typeof window !== 'undefined') {
      window.localStorage.setItem(
        LAST_SYNC_STORAGE_KEY,
        pullData.serverTimestamp
      );
    }

    return {
      skipped: false,
      pushedCount,
      pulledManifestsCount,
      serverTimestamp: pullData.serverTimestamp,
    };
  } catch (err: unknown) {
    return {
      skipped: false,
      pushedCount,
      pulledManifestsCount,
      error: err instanceof Error ? err.message : 'Unexpected sync error',
    };
  } finally {
    isSyncInProgress = false;
  }
}

/**
 * Registers automatic sync triggers when connectivity transitions from offline to online.
 */
export function registerAutoSyncListeners(): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleOnline = () => {
    void runTwoWaySync();
  };

  window.addEventListener('online', handleOnline);

  let removeCapListener: (() => Promise<void>) | null = null;
  void Network.addListener('networkStatusChange', (status) => {
    if (status.connected) {
      void runTwoWaySync();
    }
  })
    .then((handle) => {
      removeCapListener = () => handle.remove();
    })
    .catch(() => {
      // Browser runtime without native Capacitor Network plugin
    });

  return () => {
    window.removeEventListener('online', handleOnline);
    if (removeCapListener) {
      void removeCapListener();
    }
  };
}
