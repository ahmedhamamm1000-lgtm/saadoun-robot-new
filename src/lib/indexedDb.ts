import { ChatMessage, LocalCommand, MemoryFact, MemoryTombstone, SyncQueueItem } from '../types';

const DB_NAME = 'saadoun_offline_db';
const DB_VERSION = 1;

const STORES = ['messages', 'memories', 'tombstones', 'commands', 'syncQueue'] as const;
type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBDatabase | null> | null = null;

export function isIndexedDbSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbSupported()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('messages')) {
          const msgStore = db.createObjectStore('messages', { keyPath: 'id' });
          msgStore.createIndex('conversationId', 'conversationId', { unique: false });
        }
        if (!db.objectStoreNames.contains('memories')) {
          db.createObjectStore('memories', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('tombstones')) {
          db.createObjectStore('tombstones', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('commands')) {
          db.createObjectStore('commands', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('syncQueue')) {
          const qStore = db.createObjectStore('syncQueue', { keyPath: 'id' });
          qStore.createIndex('dedupeKey', 'dedupeKey', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function getAll<T>(storeName: StoreName): Promise<T[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function putItem<T>(storeName: StoreName, value: T): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function deleteItem(storeName: StoreName, id: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function clearStore(storeName: StoreName): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function idbSaveMessage(conversationId: string, msg: ChatMessage): Promise<void> {
  await putItem('messages', { ...msg, conversationId });
}

export async function idbGetMessages(conversationId: string): Promise<ChatMessage[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('messages', 'readonly');
      const index = tx.objectStore('messages').index('conversationId');
      const req = index.getAll(conversationId);
      req.onsuccess = () => {
        const rows = ((req.result as Array<ChatMessage & { conversationId?: string }>) || [])
          .sort((a, b) => a.createdAt - b.createdAt);
        resolve(rows);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function idbDeleteConversationMessages(conversationId: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('messages', 'readwrite');
      const store = tx.objectStore('messages');
      const index = store.index('conversationId');
      const req = index.getAllKeys(conversationId);
      req.onsuccess = () => {
        for (const key of req.result || []) {
          store.delete(key);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function idbSaveMemories(memories: MemoryFact[]): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('memories', 'readwrite');
      const store = tx.objectStore('memories');
      store.clear();
      for (const m of memories) store.put(m);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function idbGetMemories(): Promise<MemoryFact[]> {
  const rows = await getAll<MemoryFact>('memories');
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export async function idbAddTombstone(id: string): Promise<void> {
  const tombstone: MemoryTombstone = { id, deletedAt: Date.now() };
  await putItem('tombstones', tombstone);
}

export async function idbGetTombstones(): Promise<Set<string>> {
  const rows = await getAll<MemoryTombstone>('tombstones');
  return new Set(rows.map((r) => r.id));
}

export async function idbClearAllMemoriesAndRecordTombstones(ids: string[]): Promise<void> {
  for (const id of ids) {
    await idbAddTombstone(id);
  }
  await clearStore('memories');
}

export async function idbGetCommands(): Promise<LocalCommand[]> {
  return getAll<LocalCommand>('commands');
}

export async function idbSaveCommand(cmd: LocalCommand): Promise<void> {
  await putItem('commands', cmd);
}

export async function idbDeleteCommand(id: string): Promise<void> {
  await deleteItem('commands', id);
}

export async function idbEnqueueSync(item: Omit<SyncQueueItem, 'id' | 'status' | 'attempts' | 'createdAt'>): Promise<SyncQueueItem> {
  const existing = await getAll<SyncQueueItem>('syncQueue');
  const dup = existing.find((e) => e.dedupeKey === item.dedupeKey);
  if (dup) {
    const updated: SyncQueueItem = { ...dup, payload: item.payload, status: 'pending' };
    await putItem('syncQueue', updated);
    return updated;
  }
  const entry: SyncQueueItem = {
    id: `sync_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    dedupeKey: item.dedupeKey,
    type: item.type,
    payload: item.payload,
    status: 'pending',
    attempts: 0,
    createdAt: Date.now(),
  };
  await putItem('syncQueue', entry);
  return entry;
}

export async function idbGetSyncQueue(): Promise<SyncQueueItem[]> {
  const rows = await getAll<SyncQueueItem>('syncQueue');
  return rows.sort((a, b) => a.createdAt - b.createdAt);
}

export async function idbRemoveSyncItem(id: string): Promise<void> {
  await deleteItem('syncQueue', id);
}

export async function idbMarkSyncFailed(item: SyncQueueItem): Promise<void> {
  await putItem('syncQueue', { ...item, status: 'failed', attempts: item.attempts + 1 });
}

/**
 * Conflict resolution policy:
 * Tombstone Precedence + Last-Write-Wins (LWW).
 * Deleted items recorded in local tombstones are NEVER resurrected from remote sync.
 */
export function mergeMemoriesWithTombstones(
  local: MemoryFact[],
  remote: MemoryFact[],
  tombstones: Set<string>
): MemoryFact[] {
  const map = new Map<string, MemoryFact>();
  for (const m of remote) {
    if (!tombstones.has(m.id)) map.set(m.id, m);
  }
  for (const m of local) {
    if (tombstones.has(m.id)) continue;
    const prev = map.get(m.id);
    if (!prev || (m.updatedAt || m.createdAt) >= (prev.updatedAt || prev.createdAt)) {
      map.set(m.id, m);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
}

export function exportMemoriesJson(memories: MemoryFact[]): string {
  return JSON.stringify(
    {
      schema: 'saadoun-memory-export-v1',
      exportedAt: new Date().toISOString(),
      note: 'نسخة احتياطية للذاكرة الاختيارية فقط — خالية من مفاتيح API وكلمات المرور.',
      memories,
    },
    null,
    2
  );
}
