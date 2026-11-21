import { offlineDb, type SyncOutboxItem } from './dexie';

export async function getPendingOutboxBatch(
  limit: number = 20
): Promise<SyncOutboxItem[]> {
  return offlineDb.sync_outbox_queue
    .orderBy('timestamp')
    .limit(limit)
    .toArray();
}

export async function markOutboxItemsSynced(ids: number[]): Promise<void> {
  if (ids.length === 0) return;

  await offlineDb.transaction(
    'rw',
    offlineDb.sync_outbox_queue,
    offlineDb.gps_breadcrumbs,
    async () => {
      const items = await offlineDb.sync_outbox_queue.bulkGet(ids);
      const gpsKeys = items
        .filter(
          (item): item is SyncOutboxItem =>
            item !== undefined && item.entityType === 'GPS_BREADCRUMB'
        )
        .map((item) => item.idempotencyKey);

      if (gpsKeys.length > 0) {
        await offlineDb.gps_breadcrumbs
          .where('idempotencyKey')
          .anyOf(gpsKeys)
          .modify({ synced: 1 });
      }

      await offlineDb.sync_outbox_queue.bulkDelete(ids);
    }
  );
}

export async function markOutboxItemFailed(
  id: number,
  errorMessage: string,
  incrementRetry: boolean = true
): Promise<void> {
  const existing = await offlineDb.sync_outbox_queue.get(id);
  if (!existing) return;

  await offlineDb.sync_outbox_queue.update(id, {
    retryCount: incrementRetry ? existing.retryCount + 1 : existing.retryCount,
    lastError: errorMessage,
  });
}

export async function getPendingSyncCount(): Promise<number> {
  return offlineDb.sync_outbox_queue.count();
}
