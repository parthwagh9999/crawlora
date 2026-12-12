export {
  NEXORA_DB_NAME,
  NEXORA_DB_VERSION,
  STORE_SESSIONS,
  STORE_RECORD_BATCHES,
  STORE_WORKFLOWS,
  STORE_SETTINGS,
  NexoraDatabase,
  getNexoraDatabase,
  setNexoraDatabaseForTesting,
  type NexoraStoreName,
  type StoredSessionMetadata,
  type StoredRecordBatch,
  type StoredSettingEntry,
  type StorageBackendKind
} from './indexeddb';

export {
  DEFAULT_RECORD_BATCH_SIZE,
  createSession,
  saveSession,
  updateSessionMetadata,
  appendRecordBatch,
  replaceSessionRecords,
  getSessionMetadata,
  getSession,
  querySessionRecords,
  listSessionSummaries,
  deleteSession,
  enforceSessionRetentionLimit,
  clearAllSessions,
  estimateStorageUsage,
  resetNexoraStorage,
  saveCustomWorkflow,
  getStoredWorkflow,
  listStoredWorkflows,
  deleteStoredWorkflow,
  type CreateSessionInput,
  type SessionListFilter,
  type RecordQueryOptions,
  type PagedRecordsResult,
  type StorageUsageReport
} from './session-repository';

export {
  getAppSettings,
  saveAppSettings,
  updateAppSettings,
  resetAppSettings
} from './settings-repository';
