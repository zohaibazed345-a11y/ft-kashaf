import Dexie, { type EntityTable } from 'dexie';

export type ManifestSyncStatus =
  | 'LOCAL_DRAFT'
  | 'PENDING_SYNC'
  | 'SYNCED'
  | 'CONFLICT';

export type OutboxEntityType = 'MANIFEST' | 'GPS_BREADCRUMB' | 'AUDIT_LOG';

export interface OfflineManifestRecord {
  id: string; // UUID
  manifestNumber: string;
  driverId: string;
  vehicleId: string;
  status: string;
  syncStatus: ManifestSyncStatus;
  payload: Record<string, unknown>;
  sha256Hash?: string;
  pdfBlobUrl?: string;
  signatureBlobUrl?: string;
  updatedAt: number;
  createdAt: number;
}

export interface SyncOutboxItem {
  id?: number;
  idempotencyKey: string; // UUIDv4
  entityType: OutboxEntityType;
  actionType: string;
  payload: Record<string, unknown>;
  timestamp: number;
  retryCount: number;
  lastError?: string;
}

export interface GpsBreadcrumbRecord {
  id?: number;
  idempotencyKey: string; // UUIDv4
  driverId: string;
  vehicleId?: string;
  manifestId?: string;
  latitude: number;
  longitude: number;
  speedKmh?: number;
  heading?: number;
  recordedAt: number;
  synced: number; // 0 = false, 1 = true (IndexedDB index-friendly boolean)
}

export interface MasterCacheRecord {
  key: string;
  data: unknown;
  syncedAt: number;
}

export class KashafOfflineDB extends Dexie {
  manifest_store!: EntityTable<OfflineManifestRecord, 'id'>;
  sync_outbox_queue!: EntityTable<SyncOutboxItem, 'id'>;
  gps_breadcrumbs!: EntityTable<GpsBreadcrumbRecord, 'id'>;
  master_cache!: EntityTable<MasterCacheRecord, 'key'>;

  constructor() {
    super('FTKashafOfflineDB');

    this.version(2).stores({
      manifest_store:
        'id, manifestNumber, driverId, status, syncStatus, updatedAt',
      sync_outbox_queue:
        '++id, idempotencyKey, entityType, actionType, timestamp, retryCount',
      gps_breadcrumbs:
        '++id, idempotencyKey, driverId, manifestId, recordedAt, synced',
      master_cache: 'key, syncedAt',
    });
  }
}

export const offlineDb = new KashafOfflineDB();
