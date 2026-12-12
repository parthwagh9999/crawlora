import type {
  DataQualitySummary,
  ExtractedRecord,
  ExtractionConfig,
  ExtractionProgress,
  ExtractionSession,
  ExtractionStatus,
  SessionSummary,
  WorkflowDefinition
} from '@/types';
import {
  getNexoraDatabase,
  STORE_RECORD_BATCHES,
  STORE_SESSIONS,
  STORE_WORKFLOWS,
  type NexoraDatabase,
  type StorageBackendKind,
  type StoredRecordBatch,
  type StoredSessionMetadata
} from './indexeddb';

export const DEFAULT_RECORD_BATCH_SIZE = 250;

export interface CreateSessionInput {
  id?: string;
  title: string;
  url: string;
  domain?: string;
  status?: ExtractionStatus;
  config: ExtractionConfig;
  records?: ExtractedRecord[];
  qualitySummary?: DataQualitySummary | null;
  progress?: ExtractionProgress;
  tags?: string[];
}

export interface SessionListFilter {
  domain?: string;
  status?: ExtractionStatus;
  offset?: number;
  limit?: number;
}

export interface RecordQueryOptions {
  offset?: number;
  limit?: number;
  search?: string;
  fields?: string[];
  includeDuplicates?: boolean;
  valueMode?: 'cleaned' | 'raw';
  filterFn?: (record: ExtractedRecord) => boolean;
}

export interface PagedRecordsResult {
  records: ExtractedRecord[];
  totalRecords: number;
  totalMatched: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface StorageUsageReport {
  backend: StorageBackendKind;
  sessionCount: number;
  totalRecords: number;
  totalBatches: number;
  workflowCount: number;
  estimatedBytes: number;
  browserUsageBytes?: number;
  browserQuotaBytes?: number;
}

function generateSessionId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return 'unknown';
  }
}

function buildBatchId(sessionId: string, batchIndex: number): string {
  return `${sessionId}::${batchIndex}`;
}

function chunkRecords(
  sessionId: string,
  records: ExtractedRecord[],
  batchSize: number,
  startBatchIndex = 0,
  startRowOffset = 0
): StoredRecordBatch[] {
  const safeBatchSize = Math.max(1, batchSize);
  const batches: StoredRecordBatch[] = [];
  const now = Date.now();

  for (let i = 0; i < records.length; i += safeBatchSize) {
    const slice = records.slice(i, i + safeBatchSize);
    const batchIndex = startBatchIndex + Math.floor(i / safeBatchSize);
    batches.push({
      id: buildBatchId(sessionId, batchIndex),
      sessionId,
      batchIndex,
      startRowIndex: startRowOffset + i,
      recordCount: slice.length,
      records: slice,
      createdAt: now
    });
  }

  return batches;
}

function toSessionSummary(meta: StoredSessionMetadata): SessionSummary {
  return {
    id: meta.id,
    title: meta.title,
    url: meta.url,
    domain: meta.domain,
    status: meta.status,
    recordCount: meta.recordCount,
    qualityScore: meta.qualitySummary?.qualityScore ?? null,
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt
  };
}

function matchesSearchQuery(
  record: ExtractedRecord,
  queryLower: string,
  fields?: string[],
  valueMode: 'cleaned' | 'raw' = 'cleaned'
): boolean {
  const keys = fields && fields.length > 0 ? fields : Object.keys(record.values);
  for (const key of keys) {
    const val =
      valueMode === 'raw' && record.rawValues && record.rawValues[key] !== undefined
        ? record.rawValues[key]
        : record.values[key];
    if (val !== null && val !== undefined) {
      if (String(val).toLowerCase().includes(queryLower)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Creates and persists a new ExtractionSession with chunked batch storage.
 */
export async function createSession(
  input: CreateSessionInput | ExtractionSession,
  db: NexoraDatabase = getNexoraDatabase(),
  batchSize = DEFAULT_RECORD_BATCH_SIZE
): Promise<ExtractionSession> {
  const now = Date.now();
  const id = input.id ?? generateSessionId();
  const records = input.records ?? [];
  const domain = input.domain || extractDomain(input.url);
  const status: ExtractionStatus = input.status ?? 'idle';

  const progress: ExtractionProgress = input.progress ?? {
    sessionId: id,
    status,
    currentPage: 0,
    maxPages: input.config.pagination.maxPages,
    recordsExtracted: records.length,
    uniqueRecords: records.filter((r) => !r.isDuplicate).length,
    duplicatesSkipped: 0,
    elapsedMs: 0,
    currentAction: 'Session initialized'
  };

  const session: ExtractionSession = {
    id,
    title: input.title,
    url: input.url,
    domain,
    status,
    config: input.config,
    records,
    qualitySummary: input.qualitySummary ?? null,
    progress,
    createdAt: 'createdAt' in input ? input.createdAt : now,
    updatedAt: 'updatedAt' in input ? input.updatedAt : now,
    completedAt: 'completedAt' in input ? input.completedAt : undefined,
    tags: input.tags
  };

  await saveSession(session, db, batchSize);
  return session;
}

/**
 * Saves an ExtractionSession by storing lightweight metadata in `sessions`
 * and chunking records into `record_batches` (250 records per batch by default).
 */
export async function saveSession(
  session: ExtractionSession,
  db: NexoraDatabase = getNexoraDatabase(),
  batchSize = DEFAULT_RECORD_BATCH_SIZE
): Promise<void> {
  const safeBatchSize = Math.max(1, batchSize);
  const batches = chunkRecords(session.id, session.records, safeBatchSize);

  const meta: StoredSessionMetadata = {
    id: session.id,
    title: session.title,
    url: session.url,
    domain: session.domain || extractDomain(session.url),
    status: session.status,
    config: session.config,
    qualitySummary: session.qualitySummary,
    progress: session.progress,
    recordCount: session.records.length,
    batchCount: batches.length,
    batchSize: safeBatchSize,
    createdAt: session.createdAt,
    updatedAt: Date.now(),
    completedAt: session.completedAt,
    tags: session.tags
  };

  await db.put(STORE_SESSIONS, meta);
  await db.putMany(STORE_RECORD_BATCHES, batches);
  // Trim stale trailing batches if the session shrunk
  await db.deleteBatchesFromIndex(session.id, batches.length);
}

/**
 * Updates only session metadata without rewriting existing record batches.
 */
export async function updateSessionMetadata(
  sessionId: string,
  patch: Partial<Omit<ExtractionSession, 'id' | 'records'>>,
  db: NexoraDatabase = getNexoraDatabase()
): Promise<StoredSessionMetadata | null> {
  const existing = await db.get(STORE_SESSIONS, sessionId);
  if (!existing) {
    return null;
  }

  const updated: StoredSessionMetadata = {
    ...existing,
    ...patch,
    id: existing.id,
    updatedAt: Date.now()
  };

  await db.put(STORE_SESSIONS, updated);
  return updated;
}

/**
 * Appends a batch of newly extracted records incrementally to an existing session.
 * Automatically packs records into bounded chunks (default 250 records/batch).
 */
export async function appendRecordBatch(
  sessionId: string,
  newRecords: ExtractedRecord[],
  options: {
    batchSize?: number;
    progress?: ExtractionProgress;
    qualitySummary?: DataQualitySummary | null;
    status?: ExtractionStatus;
  } = {},
  db: NexoraDatabase = getNexoraDatabase()
): Promise<{ totalRecords: number; batchCount: number }> {
  const meta = await db.get(STORE_SESSIONS, sessionId);
  if (!meta) {
    throw new Error(`Session not found: ${sessionId}`);
  }

  if (newRecords.length === 0) {
    if (options.progress || options.qualitySummary !== undefined || options.status) {
      await updateSessionMetadata(
        sessionId,
        {
          progress: options.progress ?? meta.progress,
          qualitySummary:
            options.qualitySummary !== undefined
              ? options.qualitySummary
              : meta.qualitySummary,
          status: options.status ?? meta.status
        },
        db
      );
    }
    return { totalRecords: meta.recordCount, batchCount: meta.batchCount };
  }

  const batchSize = Math.max(1, options.batchSize ?? meta.batchSize ?? DEFAULT_RECORD_BATCH_SIZE);
  const existingBatches = await db.getBatchesBySession(sessionId);
  const toWrite: StoredRecordBatch[] = [];

  let remaining = [...newRecords];
  let currentTotal = meta.recordCount;
  let nextBatchIndex = existingBatches.length;

  // Top up the last batch if it has spare capacity so chunks stay uniform
  const lastBatch = existingBatches[existingBatches.length - 1];
  if (lastBatch && lastBatch.recordCount < batchSize) {
    const capacity = batchSize - lastBatch.recordCount;
    const fill = remaining.slice(0, capacity);
    remaining = remaining.slice(capacity);

    toWrite.push({
      ...lastBatch,
      records: [...lastBatch.records, ...fill],
      recordCount: lastBatch.recordCount + fill.length
    });
    currentTotal += fill.length;
  }

  if (remaining.length > 0) {
    const additionalBatches = chunkRecords(
      sessionId,
      remaining,
      batchSize,
      nextBatchIndex,
      currentTotal
    );
    toWrite.push(...additionalBatches);
    nextBatchIndex += additionalBatches.length;
    currentTotal += remaining.length;
  }

  await db.putMany(STORE_RECORD_BATCHES, toWrite);

  const updatedMeta: StoredSessionMetadata = {
    ...meta,
    recordCount: currentTotal,
    batchCount: nextBatchIndex,
    batchSize,
    status: options.status ?? meta.status,
    progress: options.progress ?? meta.progress,
    qualitySummary:
      options.qualitySummary !== undefined ? options.qualitySummary : meta.qualitySummary,
    updatedAt: Date.now()
  };

  await db.put(STORE_SESSIONS, updatedMeta);
  return { totalRecords: currentTotal, batchCount: nextBatchIndex };
}

/**
 * Replaces all stored records for a session (e.g. after cleaning or deduplication).
 */
export async function replaceSessionRecords(
  sessionId: string,
  records: ExtractedRecord[],
  options: {
    batchSize?: number;
    qualitySummary?: DataQualitySummary | null;
  } = {},
  db: NexoraDatabase = getNexoraDatabase()
): Promise<{ totalRecords: number; batchCount: number }> {
  const meta = await db.get(STORE_SESSIONS, sessionId);
  if (!meta) {
    throw new Error(`Session not found: ${sessionId}`);
  }

  const batchSize = Math.max(1, options.batchSize ?? meta.batchSize ?? DEFAULT_RECORD_BATCH_SIZE);
  const batches = chunkRecords(sessionId, records, batchSize);

  await db.putMany(STORE_RECORD_BATCHES, batches);
  await db.deleteBatchesFromIndex(sessionId, batches.length);

  await db.put(STORE_SESSIONS, {
    ...meta,
    recordCount: records.length,
    batchCount: batches.length,
    batchSize,
    qualitySummary:
      options.qualitySummary !== undefined ? options.qualitySummary : meta.qualitySummary,
    updatedAt: Date.now()
  });

  return { totalRecords: records.length, batchCount: batches.length };
}

/**
 * Retrieves lightweight session metadata without loading record batches.
 */
export async function getSessionMetadata(
  sessionId: string,
  db: NexoraDatabase = getNexoraDatabase()
): Promise<StoredSessionMetadata | null> {
  const meta = await db.get(STORE_SESSIONS, sessionId);
  return meta ?? null;
}

/**
 * Loads a complete ExtractionSession including all reconstructed records.
 */
export async function getSession(
  sessionId: string,
  db: NexoraDatabase = getNexoraDatabase()
): Promise<ExtractionSession | null> {
  const meta = await db.get(STORE_SESSIONS, sessionId);
  if (!meta) {
    return null;
  }

  const batches = await db.getBatchesBySession(sessionId);
  const records: ExtractedRecord[] = [];
  for (const batch of batches) {
    records.push(...batch.records);
  }

  return {
    id: meta.id,
    title: meta.title,
    url: meta.url,
    domain: meta.domain,
    status: meta.status,
    config: meta.config,
    records,
    qualitySummary: meta.qualitySummary,
    progress: meta.progress,
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
    completedAt: meta.completedAt,
    tags: meta.tags
  };
}

/**
 * Queries a page/slice of records for virtualized UI previews or search/filter operations.
 * Reads only overlapping record batches when no search/filter predicate is active.
 */
export async function querySessionRecords(
  sessionId: string,
  options: RecordQueryOptions = {},
  db: NexoraDatabase = getNexoraDatabase()
): Promise<PagedRecordsResult> {
  const offset = Math.max(0, options.offset ?? 0);
  const limit = Math.max(1, options.limit ?? 100);
  const meta = await db.get(STORE_SESSIONS, sessionId);
  if (!meta) {
    return {
      records: [],
      totalRecords: 0,
      totalMatched: 0,
      offset,
      limit,
      hasMore: false
    };
  }

  const hasSearch = Boolean(options.search && options.search.trim().length > 0);
  const hasFilter = typeof options.filterFn === 'function';
  const excludeDuplicates = options.includeDuplicates === false;

  // Fast path: direct batch slice using compound index [sessionId, batchIndex]
  if (!hasSearch && !hasFilter && !excludeDuplicates && meta.batchSize > 0) {
    const startBatch = Math.floor(offset / meta.batchSize);
    const endBatch = Math.floor((offset + limit - 1) / meta.batchSize);
    const batches = await db.getBatchesBySession(sessionId, startBatch, endBatch);

    const collected: ExtractedRecord[] = [];
    for (const batch of batches) {
      const batchStart = batch.batchIndex * meta.batchSize;
      for (let i = 0; i < batch.records.length; i += 1) {
        const globalIndex = batchStart + i;
        if (globalIndex >= offset && collected.length < limit) {
          const rec = batch.records[i];
          if (rec) {
            collected.push(rec);
          }
        }
      }
    }

    return {
      records: collected,
      totalRecords: meta.recordCount,
      totalMatched: meta.recordCount,
      offset,
      limit,
      hasMore: offset + collected.length < meta.recordCount
    };
  }

  // Filtered/search path: stream batches in order
  const allBatches = await db.getBatchesBySession(sessionId);
  const queryLower = options.search?.trim().toLowerCase() ?? '';
  const matched: ExtractedRecord[] = [];

  for (const batch of allBatches) {
    for (const record of batch.records) {
      if (excludeDuplicates && record.isDuplicate) {
        continue;
      }
      if (
        hasSearch &&
        !matchesSearchQuery(
          record,
          queryLower,
          options.fields,
          options.valueMode ?? 'cleaned'
        )
      ) {
        continue;
      }
      if (options.filterFn && !options.filterFn(record)) {
        continue;
      }
      matched.push(record);
    }
  }

  const paged = matched.slice(offset, offset + limit);
  return {
    records: paged,
    totalRecords: meta.recordCount,
    totalMatched: matched.length,
    offset,
    limit,
    hasMore: offset + paged.length < matched.length
  };
}

/**
 * Lists stored session summaries sorted by most recently updated first.
 */
export async function listSessionSummaries(
  filter: SessionListFilter = {},
  db: NexoraDatabase = getNexoraDatabase()
): Promise<SessionSummary[]> {
  const all = await db.getAll(STORE_SESSIONS);
  let filtered = all;

  if (filter.domain) {
    const domainLower = filter.domain.toLowerCase();
    filtered = filtered.filter((s) => s.domain.toLowerCase().includes(domainLower));
  }
  if (filter.status) {
    filtered = filtered.filter((s) => s.status === filter.status);
  }

  filtered.sort((a, b) => b.updatedAt - a.updatedAt);

  const offset = Math.max(0, filter.offset ?? 0);
  const sliced =
    filter.limit !== undefined
      ? filtered.slice(offset, offset + Math.max(0, filter.limit))
      : filtered.slice(offset);

  return sliced.map(toSessionSummary);
}

/**
 * Deletes a session and all of its associated record batches.
 */
export async function deleteSession(
  sessionId: string,
  db: NexoraDatabase = getNexoraDatabase()
): Promise<boolean> {
  return db.deleteSessionAndBatches(sessionId);
}

/**
 * Enforces `maxStoredSessions` retention by removing the oldest sessions beyond the limit.
 */
export async function enforceSessionRetentionLimit(
  maxStoredSessions: number,
  db: NexoraDatabase = getNexoraDatabase()
): Promise<number> {
  if (maxStoredSessions <= 0) {
    return 0;
  }
  const all = await db.getAll(STORE_SESSIONS);
  if (all.length <= maxStoredSessions) {
    return 0;
  }

  all.sort((a, b) => b.updatedAt - a.updatedAt);
  const toDelete = all.slice(maxStoredSessions);
  for (const session of toDelete) {
    await db.deleteSessionAndBatches(session.id);
  }
  return toDelete.length;
}

/**
 * Clears all extraction sessions and record batches while preserving settings & workflows.
 */
export async function clearAllSessions(
  db: NexoraDatabase = getNexoraDatabase()
): Promise<void> {
  await db.clearStore(STORE_RECORD_BATCHES);
  await db.clearStore(STORE_SESSIONS);
}

/**
 * Estimates Nexora's storage footprint across IndexedDB stores and browser StorageManager quota.
 */
export async function estimateStorageUsage(
  db: NexoraDatabase = getNexoraDatabase()
): Promise<StorageUsageReport> {
  const [sessions, batches, workflowCount] = await Promise.all([
    db.getAll(STORE_SESSIONS),
    db.getAll(STORE_RECORD_BATCHES),
    db.countStore(STORE_WORKFLOWS)
  ]);

  let totalRecords = 0;
  for (const s of sessions) {
    totalRecords += s.recordCount;
  }

  let estimatedBytes = 0;
  try {
    const encoder = new TextEncoder();
    estimatedBytes += encoder.encode(JSON.stringify(sessions)).length;
    estimatedBytes += encoder.encode(JSON.stringify(batches)).length;
  } catch {
    estimatedBytes = totalRecords * 512;
  }

  let browserUsageBytes: number | undefined;
  let browserQuotaBytes: number | undefined;

  if (
    typeof globalThis.navigator !== 'undefined' &&
    globalThis.navigator.storage &&
    typeof globalThis.navigator.storage.estimate === 'function'
  ) {
    try {
      const estimate = await globalThis.navigator.storage.estimate();
      browserUsageBytes = estimate.usage;
      browserQuotaBytes = estimate.quota;
    } catch {
      // Ignore browser quota estimate errors
    }
  }

  return {
    backend: db.getBackendKind(),
    sessionCount: sessions.length,
    totalRecords,
    totalBatches: batches.length,
    workflowCount,
    estimatedBytes,
    browserUsageBytes,
    browserQuotaBytes
  };
}

/**
 * Completely resets all Nexora IndexedDB stores (sessions, batches, workflows, settings).
 */
export async function resetNexoraStorage(
  db: NexoraDatabase = getNexoraDatabase()
): Promise<void> {
  await db.resetAll();
}

// ---------------------------------------------------------------------------
// Custom Workflow Persistence (`workflows` store)
// ---------------------------------------------------------------------------

export async function saveCustomWorkflow(
  workflow: WorkflowDefinition,
  db: NexoraDatabase = getNexoraDatabase()
): Promise<void> {
  const toSave: WorkflowDefinition = {
    ...workflow,
    updatedAt: Date.now()
  };
  await db.put(STORE_WORKFLOWS, toSave);
}

export async function getStoredWorkflow(
  workflowId: string,
  db: NexoraDatabase = getNexoraDatabase()
): Promise<WorkflowDefinition | null> {
  const wf = await db.get(STORE_WORKFLOWS, workflowId);
  return wf ?? null;
}

export async function listStoredWorkflows(
  db: NexoraDatabase = getNexoraDatabase()
): Promise<WorkflowDefinition[]> {
  const all = await db.getAll(STORE_WORKFLOWS);
  all.sort((a, b) => b.updatedAt - a.updatedAt);
  return all;
}

export async function deleteStoredWorkflow(
  workflowId: string,
  db: NexoraDatabase = getNexoraDatabase()
): Promise<boolean> {
  const existing = await db.get(STORE_WORKFLOWS, workflowId);
  if (!existing) {
    return false;
  }
  await db.delete(STORE_WORKFLOWS, workflowId);
  return true;
}
