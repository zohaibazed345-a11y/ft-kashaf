import { v4 as uuidv4 } from 'uuid';
import {
  offlineDb,
  type GpsBreadcrumbRecord,
  type OfflineManifestRecord,
} from './dexie';

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return uuidv4();
}

export async function saveOfflineManifest(
  manifestRecord: OfflineManifestRecord,
  actionType: string = 'UPSERT_MANIFEST'
): Promise<{ manifestId: string; idempotencyKey: string }> {
  const idempotencyKey = generateIdempotencyKey();
  const now = Date.now();

  const recordToSave: OfflineManifestRecord = {
    ...manifestRecord,
    updatedAt: now,
    createdAt: manifestRecord.createdAt || now,
  };

  await offlineDb.transaction(
    'rw',
    offlineDb.manifest_store,
    offlineDb.sync_outbox_queue,
    async () => {
      await offlineDb.manifest_store.put(recordToSave);
      await offlineDb.sync_outbox_queue.add({
        idempotencyKey,
        entityType: 'MANIFEST',
        actionType,
        payload: {
          manifestId: recordToSave.id,
          manifestNumber: recordToSave.manifestNumber,
          driverId: recordToSave.driverId,
          vehicleId: recordToSave.vehicleId,
          status: recordToSave.status,
          sha256Hash: recordToSave.sha256Hash,
          ...recordToSave.payload,
        },
        timestamp: now,
        retryCount: 0,
      });
    }
  );

  return { manifestId: recordToSave.id, idempotencyKey };
}

export interface GpsBreadcrumbInput {
  driverId: string;
  vehicleId?: string;
  manifestId?: string;
  latitude: number;
  longitude: number;
  speedKmh?: number;
  heading?: number;
  recordedAt?: number;
}

export async function recordOfflineGpsBreadcrumb(
  breadcrumb: GpsBreadcrumbInput
): Promise<{ id: number; idempotencyKey: string }> {
  const idempotencyKey = generateIdempotencyKey();
  const recordedAt = breadcrumb.recordedAt ?? Date.now();

  const record: GpsBreadcrumbRecord = {
    idempotencyKey,
    driverId: breadcrumb.driverId,
    vehicleId: breadcrumb.vehicleId,
    manifestId: breadcrumb.manifestId,
    latitude: breadcrumb.latitude,
    longitude: breadcrumb.longitude,
    speedKmh: breadcrumb.speedKmh,
    heading: breadcrumb.heading,
    recordedAt,
    synced: 0,
  };

  let insertedId = 0;

  await offlineDb.transaction(
    'rw',
    offlineDb.gps_breadcrumbs,
    offlineDb.sync_outbox_queue,
    async () => {
      const id = await offlineDb.gps_breadcrumbs.add(record);
      insertedId = id ?? 0;

      await offlineDb.sync_outbox_queue.add({
        idempotencyKey,
        entityType: 'GPS_BREADCRUMB',
        actionType: 'RECORD_BREADCRUMB',
        payload: {
          driverId: record.driverId,
          vehicleId: record.vehicleId,
          manifestId: record.manifestId,
          latitude: record.latitude,
          longitude: record.longitude,
          speedKmh: record.speedKmh,
          heading: record.heading,
          recordedAt: record.recordedAt,
        },
        timestamp: recordedAt,
        retryCount: 0,
      });
    }
  );

  return { id: insertedId, idempotencyKey };
}

export async function cacheMasterData(
  key: string,
  data: unknown
): Promise<void> {
  await offlineDb.master_cache.put({
    key,
    data,
    syncedAt: Date.now(),
  });
}

export async function getCachedMasterData<T>(key: string): Promise<T | null> {
  const entry = await offlineDb.master_cache.get(key);
  if (!entry) return null;
  return entry.data as T;
}

/**
 * Clears sensitive cached master records on logout.
 * Preserves unsynced outbox items/manifests unless explicitly flushed.
 */
export async function clearOfflineWorkspaceForLogout(): Promise<void> {
  await offlineDb.transaction('rw', offlineDb.master_cache, async () => {
    await offlineDb.master_cache.clear();
  });
}
