import type {
  AppSettings,
  DataQualitySummary,
  ExtractedRecord,
  ExtractionConfig,
  ExtractionProgress,
  ExtractionStatus,
  WorkflowDefinition
} from '@/types';

export const NEXORA_DB_NAME = 'nexora_db';
export const NEXORA_DB_VERSION = 1;

export const STORE_SESSIONS = 'sessions';
export const STORE_RECORD_BATCHES = 'record_batches';
export const STORE_WORKFLOWS = 'workflows';
export const STORE_SETTINGS = 'settings';

export type NexoraStoreName =
  | typeof STORE_SESSIONS
  | typeof STORE_RECORD_BATCHES
  | typeof STORE_WORKFLOWS
  | typeof STORE_SETTINGS;

export interface StoredSessionMetadata {
  id: string;
  title: string;
  url: string;
  domain: string;
  status: ExtractionStatus;
  config: ExtractionConfig;
  qualitySummary: DataQualitySummary | null;
  progress: ExtractionProgress;
  recordCount: number;
  batchCount: number;
  batchSize: number;
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
  tags?: string[];
}

export interface StoredRecordBatch {
  id: string;
  sessionId: string;
  batchIndex: number;
  startRowIndex: number;
  recordCount: number;
  records: ExtractedRecord[];
  createdAt: number;
}

export interface StoredSettingEntry {
  key: string;
  value: AppSettings | unknown;
  updatedAt: number;
}

export interface StoreRecordMap {
  [STORE_SESSIONS]: StoredSessionMetadata;
  [STORE_RECORD_BATCHES]: StoredRecordBatch;
  [STORE_WORKFLOWS]: WorkflowDefinition;
  [STORE_SETTINGS]: StoredSettingEntry;
}

export type StorageBackendKind = 'indexeddb' | 'memory';

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionToPromise(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function getKeyPathForStore(store: NexoraStoreName): string {
  return store === STORE_SETTINGS ? 'key' : 'id';
}

function createMemoryStoreState(): {
  [K in NexoraStoreName]: Map<string, StoreRecordMap[K]>;
} {
  return {
    [STORE_SESSIONS]: new Map<string, StoredSessionMetadata>(),
    [STORE_RECORD_BATCHES]: new Map<string, StoredRecordBatch>(),
    [STORE_WORKFLOWS]: new Map<string, WorkflowDefinition>(),
    [STORE_SETTINGS]: new Map<string, StoredSettingEntry>()
  };
}

class MemoryStorageAdapter {
  private stores = createMemoryStoreState();

  get<K extends NexoraStoreName>(
    store: K,
    key: string
  ): Promise<StoreRecordMap[K] | undefined> {
    const found = this.stores[store].get(key);
    return Promise.resolve(found ? structuredCloneSafe(found) : undefined);
  }

  put<K extends NexoraStoreName>(store: K, value: StoreRecordMap[K]): Promise<void> {
    const keyField = getKeyPathForStore(store);
    const key = String((value as unknown as Record<string, unknown>)[keyField]);
    this.stores[store].set(key, structuredCloneSafe(value));
    return Promise.resolve();
  }

  putMany<K extends NexoraStoreName>(
    store: K,
    values: StoreRecordMap[K][]
  ): Promise<void> {
    const keyField = getKeyPathForStore(store);
    for (const value of values) {
      const key = String((value as unknown as Record<string, unknown>)[keyField]);
      this.stores[store].set(key, structuredCloneSafe(value));
    }
    return Promise.resolve();
  }

  delete(store: NexoraStoreName, key: string): Promise<void> {
    this.stores[store].delete(key);
    return Promise.resolve();
  }

  getAll<K extends NexoraStoreName>(store: K): Promise<StoreRecordMap[K][]> {
    return Promise.resolve(
      Array.from(this.stores[store].values()).map((item) => structuredCloneSafe(item))
    );
  }

  getBatchesBySession(
    sessionId: string,
    minBatchIndex?: number,
    maxBatchIndex?: number
  ): Promise<StoredRecordBatch[]> {
    const batches = Array.from(this.stores[STORE_RECORD_BATCHES].values())
      .filter((b) => {
        if (b.sessionId !== sessionId) return false;
        if (minBatchIndex !== undefined && b.batchIndex < minBatchIndex) return false;
        if (maxBatchIndex !== undefined && b.batchIndex > maxBatchIndex) return false;
        return true;
      })
      .sort((a, b) => a.batchIndex - b.batchIndex)
      .map((b) => structuredCloneSafe(b));
    return Promise.resolve(batches);
  }

  deleteSessionAndBatches(sessionId: string): Promise<boolean> {
    const existed = this.stores[STORE_SESSIONS].delete(sessionId);
    for (const [key, batch] of this.stores[STORE_RECORD_BATCHES].entries()) {
      if (batch.sessionId === sessionId) {
        this.stores[STORE_RECORD_BATCHES].delete(key);
      }
    }
    return Promise.resolve(existed);
  }

  deleteBatchesFromIndex(sessionId: string, minBatchIndex: number): Promise<void> {
    for (const [key, batch] of this.stores[STORE_RECORD_BATCHES].entries()) {
      if (batch.sessionId === sessionId && batch.batchIndex >= minBatchIndex) {
        this.stores[STORE_RECORD_BATCHES].delete(key);
      }
    }
    return Promise.resolve();
  }

  clearStore(store: NexoraStoreName): Promise<void> {
    this.stores[store].clear();
    return Promise.resolve();
  }

  countStore(store: NexoraStoreName): Promise<number> {
    return Promise.resolve(this.stores[store].size);
  }

  resetAll(): Promise<void> {
    this.stores = createMemoryStoreState();
    return Promise.resolve();
  }
}

function structuredCloneSafe<T>(value: T): T {
  if (typeof globalThis.structuredClone === 'function') {
    try {
      return globalThis.structuredClone(value);
    } catch {
      // Fallback below
    }
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function hasUsableIndexedDB(): boolean {
  return (
    typeof globalThis.indexedDB !== 'undefined' &&
    typeof globalThis.indexedDB.open === 'function'
  );
}

class IndexedDBAdapter {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = globalThis.indexedDB.open(NEXORA_DB_NAME, NEXORA_DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;

        if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
          const sessionStore = db.createObjectStore(STORE_SESSIONS, {
            keyPath: 'id'
          });
          sessionStore.createIndex('updatedAt', 'updatedAt', { unique: false });
          sessionStore.createIndex('domain', 'domain', { unique: false });
          sessionStore.createIndex('status', 'status', { unique: false });
        }

        if (!db.objectStoreNames.contains(STORE_RECORD_BATCHES)) {
          const batchStore = db.createObjectStore(STORE_RECORD_BATCHES, {
            keyPath: 'id'
          });
          batchStore.createIndex('sessionId', 'sessionId', { unique: false });
          batchStore.createIndex('sessionBatch', ['sessionId', 'batchIndex'], {
            unique: true
          });
        }

        if (!db.objectStoreNames.contains(STORE_WORKFLOWS)) {
          const wfStore = db.createObjectStore(STORE_WORKFLOWS, {
            keyPath: 'id'
          });
          wfStore.createIndex('category', 'category', { unique: false });
          wfStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        }

        if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
          db.createObjectStore(STORE_SETTINGS, {
            keyPath: 'key'
          });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          this.dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        this.dbPromise = null;
        reject(request.error ?? new Error('Failed to open nexora_db'));
      };
    });

    return this.dbPromise;
  }

  async get<K extends NexoraStoreName>(
    store: K,
    key: string
  ): Promise<StoreRecordMap[K] | undefined> {
    const db = await this.open();
    const tx = db.transaction(store, 'readonly');
    const result = await requestToPromise(
      tx.objectStore(store).get(key) as IDBRequest<StoreRecordMap[K] | undefined>
    );
    await transactionToPromise(tx);
    return result;
  }

  async put<K extends NexoraStoreName>(
    store: K,
    value: StoreRecordMap[K]
  ): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    await transactionToPromise(tx);
  }

  async putMany<K extends NexoraStoreName>(
    store: K,
    values: StoreRecordMap[K][]
  ): Promise<void> {
    if (values.length === 0) {
      return;
    }
    const db = await this.open();
    const tx = db.transaction(store, 'readwrite');
    const objStore = tx.objectStore(store);
    for (const value of values) {
      objStore.put(value);
    }
    await transactionToPromise(tx);
  }

  async delete(store: NexoraStoreName, key: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    await transactionToPromise(tx);
  }

  async getAll<K extends NexoraStoreName>(store: K): Promise<StoreRecordMap[K][]> {
    const db = await this.open();
    const tx = db.transaction(store, 'readonly');
    const result = await requestToPromise(
      tx.objectStore(store).getAll() as IDBRequest<StoreRecordMap[K][]>
    );
    await transactionToPromise(tx);
    return result;
  }

  async getBatchesBySession(
    sessionId: string,
    minBatchIndex?: number,
    maxBatchIndex?: number
  ): Promise<StoredRecordBatch[]> {
    const db = await this.open();
    const tx = db.transaction(STORE_RECORD_BATCHES, 'readonly');
    const store = tx.objectStore(STORE_RECORD_BATCHES);

    let batches: StoredRecordBatch[];
    if (
      minBatchIndex !== undefined &&
      maxBatchIndex !== undefined &&
      typeof IDBKeyRange !== 'undefined' &&
      store.indexNames.contains('sessionBatch')
    ) {
      const range = IDBKeyRange.bound(
        [sessionId, minBatchIndex],
        [sessionId, maxBatchIndex]
      );
      batches = await requestToPromise(
        store.index('sessionBatch').getAll(range) as IDBRequest<StoredRecordBatch[]>
      );
    } else if (
      typeof IDBKeyRange !== 'undefined' &&
      store.indexNames.contains('sessionId')
    ) {
      batches = await requestToPromise(
        store
          .index('sessionId')
          .getAll(IDBKeyRange.only(sessionId)) as IDBRequest<StoredRecordBatch[]>
      );
    } else {
      const all = await requestToPromise(
        store.getAll() as IDBRequest<StoredRecordBatch[]>
      );
      batches = all.filter((b) => b.sessionId === sessionId);
    }

    await transactionToPromise(tx);

    return batches
      .filter((b) => {
        if (minBatchIndex !== undefined && b.batchIndex < minBatchIndex) return false;
        if (maxBatchIndex !== undefined && b.batchIndex > maxBatchIndex) return false;
        return true;
      })
      .sort((a, b) => a.batchIndex - b.batchIndex);
  }

  async deleteSessionAndBatches(sessionId: string): Promise<boolean> {
    const db = await this.open();
    const tx = db.transaction([STORE_SESSIONS, STORE_RECORD_BATCHES], 'readwrite');
    const sessionStore = tx.objectStore(STORE_SESSIONS);
    const batchStore = tx.objectStore(STORE_RECORD_BATCHES);

    const existing = await requestToPromise(
      sessionStore.get(sessionId) as IDBRequest<StoredSessionMetadata | undefined>
    );
    if (existing) {
      sessionStore.delete(sessionId);
    }

    if (
      typeof IDBKeyRange !== 'undefined' &&
      batchStore.indexNames.contains('sessionId')
    ) {
      const index = batchStore.index('sessionId');
      await new Promise<void>((resolve, reject) => {
        const cursorReq = index.openCursor(IDBKeyRange.only(sessionId));
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          } else {
            resolve();
          }
        };
        cursorReq.onerror = () =>
          reject(cursorReq.error ?? new Error('Failed deleting session batches'));
      });
    } else {
      const allBatches = await requestToPromise(
        batchStore.getAll() as IDBRequest<StoredRecordBatch[]>
      );
      for (const batch of allBatches) {
        if (batch.sessionId === sessionId) {
          batchStore.delete(batch.id);
        }
      }
    }

    await transactionToPromise(tx);
    return Boolean(existing);
  }

  async deleteBatchesFromIndex(sessionId: string, minBatchIndex: number): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORE_RECORD_BATCHES, 'readwrite');
    const batchStore = tx.objectStore(STORE_RECORD_BATCHES);
    const batches = await requestToPromise(
      (typeof IDBKeyRange !== 'undefined' && batchStore.indexNames.contains('sessionId')
        ? batchStore.index('sessionId').getAll(IDBKeyRange.only(sessionId))
        : batchStore.getAll()) as IDBRequest<StoredRecordBatch[]>
    );

    for (const batch of batches) {
      if (batch.sessionId === sessionId && batch.batchIndex >= minBatchIndex) {
        batchStore.delete(batch.id);
      }
    }
    await transactionToPromise(tx);
  }

  async clearStore(store: NexoraStoreName): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).clear();
    await transactionToPromise(tx);
  }

  async countStore(store: NexoraStoreName): Promise<number> {
    const db = await this.open();
    const tx = db.transaction(store, 'readonly');
    const count = await requestToPromise(tx.objectStore(store).count());
    await transactionToPromise(tx);
    return count;
  }

  async resetAll(): Promise<void> {
    if (this.dbPromise) {
      try {
        const db = await this.dbPromise;
        db.close();
      } catch {
        // Ignore close error during reset
      }
      this.dbPromise = null;
    }

    await new Promise<void>((resolve, reject) => {
      const req = globalThis.indexedDB.deleteDatabase(NEXORA_DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('Failed deleting database'));
      req.onblocked = () => resolve();
    });
  }
}

export class NexoraDatabase {
  private idbAdapter = new IndexedDBAdapter();
  private memoryAdapter = new MemoryStorageAdapter();
  private forceMemory: boolean;

  constructor(forceMemory = false) {
    this.forceMemory = forceMemory;
  }

  getBackendKind(): StorageBackendKind {
    if (this.forceMemory || !hasUsableIndexedDB()) {
      return 'memory';
    }
    return 'indexeddb';
  }

  private getAdapter(): IndexedDBAdapter | MemoryStorageAdapter {
    return this.getBackendKind() === 'indexeddb'
      ? this.idbAdapter
      : this.memoryAdapter;
  }

  private async runWithFallback<T>(
    operation: (adapter: IndexedDBAdapter | MemoryStorageAdapter) => Promise<T>
  ): Promise<T> {
    const adapter = this.getAdapter();
    try {
      return await operation(adapter);
    } catch (error) {
      if (adapter === this.idbAdapter) {
        this.forceMemory = true;
        return operation(this.memoryAdapter);
      }
      throw error;
    }
  }

  get<K extends NexoraStoreName>(
    store: K,
    key: string
  ): Promise<StoreRecordMap[K] | undefined> {
    return this.runWithFallback((adapter) => adapter.get(store, key));
  }

  put<K extends NexoraStoreName>(
    store: K,
    value: StoreRecordMap[K]
  ): Promise<void> {
    return this.runWithFallback((adapter) => adapter.put(store, value));
  }

  putMany<K extends NexoraStoreName>(
    store: K,
    values: StoreRecordMap[K][]
  ): Promise<void> {
    return this.runWithFallback((adapter) => adapter.putMany(store, values));
  }

  delete(store: NexoraStoreName, key: string): Promise<void> {
    return this.runWithFallback((adapter) => adapter.delete(store, key));
  }

  getAll<K extends NexoraStoreName>(store: K): Promise<StoreRecordMap[K][]> {
    return this.runWithFallback((adapter) => adapter.getAll(store));
  }

  getBatchesBySession(
    sessionId: string,
    minBatchIndex?: number,
    maxBatchIndex?: number
  ): Promise<StoredRecordBatch[]> {
    return this.runWithFallback((adapter) =>
      adapter.getBatchesBySession(sessionId, minBatchIndex, maxBatchIndex)
    );
  }

  deleteSessionAndBatches(sessionId: string): Promise<boolean> {
    return this.runWithFallback((adapter) =>
      adapter.deleteSessionAndBatches(sessionId)
    );
  }

  deleteBatchesFromIndex(sessionId: string, minBatchIndex: number): Promise<void> {
    return this.runWithFallback((adapter) =>
      adapter.deleteBatchesFromIndex(sessionId, minBatchIndex)
    );
  }

  clearStore(store: NexoraStoreName): Promise<void> {
    return this.runWithFallback((adapter) => adapter.clearStore(store));
  }

  countStore(store: NexoraStoreName): Promise<number> {
    return this.runWithFallback((adapter) => adapter.countStore(store));
  }

  async resetAll(): Promise<void> {
    await this.memoryAdapter.resetAll();
    if (!this.forceMemory && hasUsableIndexedDB()) {
      await this.idbAdapter.resetAll();
    }
  }
}

let sharedDbInstance: NexoraDatabase | null = null;

/**
 * Returns the shared NexoraDatabase singleton (IndexedDB in browser, memory fallback in pure Node).
 */
export function getNexoraDatabase(): NexoraDatabase {
  if (!sharedDbInstance) {
    sharedDbInstance = new NexoraDatabase();
  }
  return sharedDbInstance;
}

/**
 * Replaces or resets the shared database instance (useful in unit tests).
 */
export function setNexoraDatabaseForTesting(db: NexoraDatabase | null): void {
  sharedDbInstance = db;
}
