import type {
  ActiveTabInfo,
  CleaningRuleConfig,
  DataQualitySummary,
  DiscoveredFieldCandidate,
  ExportFormat,
  ExportOptions,
  ExportResult,
  ExtractedRecord,
  ExtractionConfig,
  ExtractionSession,
  FieldSchema,
  NexoraMessage,
  NexoraResponse,
  PageInspectionResult,
  SelectorPickMode,
  SessionSummary,
  WorkflowDefinition
} from '@/types';
import { cleanWithToggles } from '@/engine/cleaner';
import {
  downloadExportArtifact,
  exportData,
  exportMultiTable,
  generateExportPreview,
  renderExportFilename,
  type ExportTableInput,
  type ExtendedExportOptions
} from '@/export';
import {
  clearAllSessions as clearStoredSessions,
  deleteSession as deleteStoredSession,
  deleteStoredWorkflow,
  estimateStorageUsage,
  getAppSettings,
  getSession as getStoredSession,
  listSessionSummaries,
  listStoredWorkflows,
  resetAppSettings,
  saveCustomWorkflow as saveStoredCustomWorkflow,
  saveSession as saveStoredSession,
  updateAppSettings
} from '@/storage';
import {
  DEFAULT_EXTENDED_SETTINGS,
  type CleaningToggleState,
  type ExtendedSettings,
  type StorageStats
} from '@/ui/types/navigation';

const EXTENDED_SETTINGS_KEY = 'nexora_extended_settings_v1';

export function hasChromeRuntime(): boolean {
  return typeof chrome !== 'undefined' && typeof chrome.runtime?.sendMessage === 'function';
}

export async function sendRuntimeMessage<T = unknown>(
  message: NexoraMessage,
  timeoutMs = 12000
): Promise<NexoraResponse<T>> {
  if (!hasChromeRuntime()) {
    return { ok: false, error: 'Chrome extension runtime is unavailable in this environment.' };
  }

  return new Promise<NexoraResponse<T>>((resolve) => {
    let settled = false;
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            if (settled) return;
            settled = true;
            resolve({
              ok: false,
              error: 'Request timed out while waiting for the page to respond.'
            });
          }, timeoutMs)
        : undefined;

    const finish = (res: NexoraResponse<T>) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      resolve(res);
    };

    try {
      chrome.runtime.sendMessage(message, (response: NexoraResponse<T> | undefined) => {
        const lastError = chrome.runtime.lastError;
        if (lastError) {
          finish({ ok: false, error: lastError.message ?? 'Runtime communication error.' });
          return;
        }
        if (!response) {
          finish({ ok: false, error: 'No response received from background service worker.' });
          return;
        }
        finish(response);
      });
    } catch (err) {
      finish({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to dispatch runtime message.'
      });
    }
  });
}

export async function getActiveTab(): Promise<NexoraResponse<ActiveTabInfo>> {
  return sendRuntimeMessage<ActiveTabInfo>({ type: 'NEXORA_GET_ACTIVE_TAB' });
}

export async function openSidePanel(tabId?: number): Promise<NexoraResponse<void>> {
  if (typeof chrome !== 'undefined' && chrome.sidePanel?.open && tabId !== undefined) {
    try {
      await chrome.sidePanel.open({ tabId });
      return { ok: true };
    } catch {
      // Fallback to service worker routing
    }
  }
  return sendRuntimeMessage<void>({ type: 'NEXORA_OPEN_SIDEPANEL', payload: { tabId } });
}

export async function openDataViewerWindow(payload?: {
  tabId?: number;
  tableId?: string;
  inspection?: PageInspectionResult;
}): Promise<NexoraResponse<{ windowId?: number }>> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local && payload?.inspection) {
    try {
      await chrome.storage.local.set({
        nexora_viewer_state_v1: {
          tabId: payload.tabId,
          selectedTableId: payload.tableId ?? null,
          inspection: payload.inspection
        }
      });
    } catch {
      // Ignore storage write issue
    }
  }

  // Open directly via chrome.windows.create from extension UI when available (avoids large IPC payload)
  if (typeof chrome !== 'undefined' && chrome.windows?.create && chrome.runtime?.getURL) {
    try {
      const baseViewerUrl = chrome.runtime.getURL('viewer.html');
      if (chrome.tabs?.query) {
        const allTabs = await chrome.tabs.query({});
        const existingViewer = allTabs.find((t) => t.url?.startsWith(baseViewerUrl));
        if (existingViewer && typeof existingViewer.windowId === 'number') {
          try {
            await chrome.windows.update(existingViewer.windowId, {
              state: 'normal',
              focused: true
            });
            if (typeof existingViewer.id === 'number') {
              await chrome.tabs.update(existingViewer.id, { active: true }).catch(() => {});
            }
            return { ok: true, data: { windowId: existingViewer.windowId } };
          } catch {
            // Existing viewer window is no longer valid; fall through to create a fresh popup window
          }
        }
      }

      const qs = new URLSearchParams();
      if (typeof payload?.tabId === 'number') qs.set('tabId', String(payload.tabId));
      if (payload?.tableId) qs.set('tableId', payload.tableId);
      const viewerUrl = qs.toString() ? `${baseViewerUrl}?${qs.toString()}` : baseViewerUrl;

      const created = await chrome.windows.create({
        url: viewerUrl,
        type: 'popup',
        width: 1280,
        height: 860,
        focused: true
      });
      return { ok: true, data: { windowId: created.id } };
    } catch {
      // Fall through to service worker fallback
    }
  }

  return sendRuntimeMessage<{ windowId?: number }>({
    type: 'NEXORA_OPEN_VIEWER',
    payload: { tabId: payload?.tabId, tableId: payload?.tableId }
  });
}

export async function inspectActivePage(options?: {
  tabId?: number;
  includeHidden?: boolean;
  maxPreviewRows?: number;
}): Promise<NexoraResponse<PageInspectionResult>> {
  return sendRuntimeMessage<PageInspectionResult>({
    type: 'NEXORA_INSPECT_PAGE',
    payload: options
  });
}

export async function highlightPageElement(payload: {
  tabId?: number;
  selector: string;
  rowSelector?: string;
  fields?: Array<Pick<FieldSchema, 'name' | 'key' | 'selector' | 'attribute' | 'dataType' | 'enabled'>>;
  label?: string;
  color?: string;
  scrollIntoView?: boolean;
}): Promise<NexoraResponse<void>> {
  return sendRuntimeMessage<void>({
    type: 'NEXORA_HIGHLIGHT_ELEMENT',
    payload
  });
}

export async function clearPageHighlights(tabId?: number): Promise<NexoraResponse<void>> {
  return sendRuntimeMessage<void>({
    type: 'NEXORA_CLEAR_HIGHLIGHTS',
    payload: { tabId }
  });
}

export async function startElementPicker(
  mode: SelectorPickMode,
  tabId?: number,
  containerSelector?: string,
  extra?: { rowSelector?: string; targetTableId?: string }
): Promise<NexoraResponse<void>> {
  return sendRuntimeMessage<void>({
    type: 'NEXORA_START_PICKER',
    payload: {
      tabId,
      mode,
      containerSelector,
      rowSelector: extra?.rowSelector,
      targetTableId: extra?.targetTableId
    }
  });
}

export async function discoverAdditionalTableFields(payload: {
  tabId?: number;
  tableId?: string;
  containerSelector?: string;
  rowSelector: string;
  existingFields: FieldSchema[];
  includeHidden?: boolean;
}): Promise<NexoraResponse<DiscoveredFieldCandidate[]>> {
  return sendRuntimeMessage<DiscoveredFieldCandidate[]>({
    type: 'NEXORA_DISCOVER_TABLE_FIELDS',
    payload
  });
}

export async function extractTablePreviewRows(payload: {
  tabId?: number;
  containerSelector?: string;
  rowSelector: string;
  fields: FieldSchema[];
  includeHidden?: boolean;
  maxRows?: number;
}): Promise<NexoraResponse<Record<string, string>[]>> {
  return sendRuntimeMessage<Record<string, string>[]>({
    type: 'NEXORA_EXTRACT_TABLE_FIELDS',
    payload
  });
}

export async function stopElementPicker(tabId?: number): Promise<NexoraResponse<void>> {
  return sendRuntimeMessage<void>({
    type: 'NEXORA_STOP_PICKER',
    payload: { tabId }
  });
}

export async function startExtractionRun(payload: {
  tabId?: number;
  sessionId: string;
  config: ExtractionConfig;
}): Promise<NexoraResponse<void>> {
  return sendRuntimeMessage<void>({
    type: 'NEXORA_START_EXTRACTION',
    payload
  });
}

export async function pauseExtractionRun(
  sessionId: string,
  tabId?: number
): Promise<NexoraResponse<void>> {
  return sendRuntimeMessage<void>({
    type: 'NEXORA_PAUSE_EXTRACTION',
    payload: { sessionId, tabId }
  });
}

export async function resumeExtractionRun(
  sessionId: string,
  tabId?: number
): Promise<NexoraResponse<void>> {
  return sendRuntimeMessage<void>({
    type: 'NEXORA_RESUME_EXTRACTION',
    payload: { sessionId, tabId }
  });
}

export async function stopExtractionRun(
  sessionId: string,
  tabId?: number
): Promise<NexoraResponse<void>> {
  return sendRuntimeMessage<void>({
    type: 'NEXORA_STOP_EXTRACTION',
    payload: { sessionId, tabId }
  });
}

export async function stopNextPageExtraction(
  sessionId: string,
  tabId?: number
): Promise<NexoraResponse<void>> {
  return sendRuntimeMessage<void>({
    type: 'NEXORA_STOP_NEXT_PAGE',
    payload: { sessionId, tabId }
  });
}

// ---------------------------------------------------------------------------
// Permissions Helpers
// ---------------------------------------------------------------------------

export interface PermissionStatusInfo {
  hasAllUrls: boolean;
  hasActiveTab: boolean;
  hasScripting: boolean;
  hasDownloads: boolean;
  currentOriginGranted: boolean;
  origins: string[];
}

export async function checkPermissions(tabUrl?: string): Promise<PermissionStatusInfo> {
  const fallback: PermissionStatusInfo = {
    hasAllUrls: false,
    hasActiveTab: true,
    hasScripting: true,
    hasDownloads: true,
    currentOriginGranted: false,
    origins: []
  };

  if (typeof chrome === 'undefined' || !chrome.permissions?.getAll) {
    return fallback;
  }

  try {
    const all = await chrome.permissions.getAll();
    const origins = all.origins ?? [];
    const perms = all.permissions ?? [];
    const hasAllUrls =
      origins.includes('<all_urls>') ||
      (origins.includes('http://*/*') && origins.includes('https://*/*'));

    let currentOriginGranted = hasAllUrls;
    if (!currentOriginGranted && tabUrl && /^https?:/i.test(tabUrl)) {
      const originPattern = `${new URL(tabUrl).origin}/*`;
      currentOriginGranted = await chrome.permissions.contains({ origins: [originPattern] });
    }

    return {
      hasAllUrls,
      hasActiveTab: perms.includes('activeTab'),
      hasScripting: perms.includes('scripting'),
      hasDownloads: perms.includes('downloads'),
      currentOriginGranted,
      origins
    };
  } catch {
    return fallback;
  }
}

export async function requestOptionalOriginPermission(tabUrl?: string): Promise<boolean> {
  if (typeof chrome === 'undefined' || !chrome.permissions?.request) {
    return false;
  }

  try {
    const origins =
      tabUrl && /^https?:/i.test(tabUrl)
        ? [`${new URL(tabUrl).origin}/*`]
        : ['http://*/*', 'https://*/*'];
    return await chrome.permissions.request({ origins });
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Settings Persistence (IndexedDB AppSettings + Extended UI Preferences)
// ---------------------------------------------------------------------------

async function readExtendedPrefs(): Promise<Partial<ExtendedSettings>> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    try {
      const result = await chrome.storage.local.get(EXTENDED_SETTINGS_KEY);
      if (result && result[EXTENDED_SETTINGS_KEY]) {
        return result[EXTENDED_SETTINGS_KEY] as Partial<ExtendedSettings>;
      }
    } catch {
      // Ignore
    }
  } else if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(EXTENDED_SETTINGS_KEY);
      if (raw) return JSON.parse(raw) as Partial<ExtendedSettings>;
    } catch {
      // Ignore
    }
  }
  return {};
}

async function writeExtendedPrefs(next: ExtendedSettings): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    try {
      await chrome.storage.local.set({ [EXTENDED_SETTINGS_KEY]: next });
    } catch {
      // Ignore
    }
  } else if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(EXTENDED_SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }
}

export async function loadSettings(): Promise<ExtendedSettings> {
  const [baseSettings, extendedPrefs] = await Promise.all([
    getAppSettings().catch(() => DEFAULT_EXTENDED_SETTINGS),
    readExtendedPrefs()
  ]);
  return {
    ...DEFAULT_EXTENDED_SETTINGS,
    ...extendedPrefs,
    ...baseSettings
  };
}

export async function saveSettings(partial: Partial<ExtendedSettings>): Promise<ExtendedSettings> {
  const current = await loadSettings();
  const next: ExtendedSettings = { ...current, ...partial };
  await Promise.all([
    updateAppSettings(next).catch(() => next),
    writeExtendedPrefs(next)
  ]);

  if (hasChromeRuntime()) {
    await sendRuntimeMessage({ type: 'NEXORA_UPDATE_SETTINGS', payload: next });
  }

  return next;
}

export async function resetAllSettings(): Promise<ExtendedSettings> {
  const baseDefaults = await resetAppSettings().catch(() => DEFAULT_EXTENDED_SETTINGS);
  const defaults: ExtendedSettings = {
    ...DEFAULT_EXTENDED_SETTINGS,
    ...baseDefaults
  };
  await writeExtendedPrefs(defaults);
  if (hasChromeRuntime()) {
    await sendRuntimeMessage({ type: 'NEXORA_UPDATE_SETTINGS', payload: defaults });
  }
  return defaults;
}

// ---------------------------------------------------------------------------
// IndexedDB Session & Storage Persistence (`src/storage/`)
// ---------------------------------------------------------------------------

export async function listSessions(): Promise<SessionSummary[]> {
  try {
    const localList = await listSessionSummaries();
    if (localList.length > 0) return localList;
  } catch {
    // Fall through to runtime query
  }
  if (hasChromeRuntime()) {
    const res = await sendRuntimeMessage<SessionSummary[]>({ type: 'NEXORA_LIST_SESSIONS' });
    if (res.ok && Array.isArray(res.data)) {
      return res.data;
    }
  }
  return [];
}

export async function getSession(sessionId: string): Promise<ExtractionSession | null> {
  try {
    const sess = await getStoredSession(sessionId);
    if (sess) return sess;
  } catch {
    // Fall through
  }
  if (hasChromeRuntime()) {
    const res = await sendRuntimeMessage<ExtractionSession>({
      type: 'NEXORA_GET_SESSION',
      payload: { sessionId }
    });
    if (res.ok && res.data) {
      return res.data;
    }
  }
  return null;
}

export async function saveSession(session: ExtractionSession): Promise<void> {
  await saveStoredSession(session);
  if (hasChromeRuntime()) {
    await sendRuntimeMessage({
      type: 'NEXORA_SAVE_SESSION',
      payload: { session }
    });
  }
}

export async function deleteSession(sessionId: string): Promise<void> {
  await deleteStoredSession(sessionId);
  if (hasChromeRuntime()) {
    await sendRuntimeMessage({
      type: 'NEXORA_DELETE_SESSION',
      payload: { sessionId }
    });
  }
}

export async function clearAllSessions(): Promise<void> {
  await clearStoredSessions();
}

export async function getStorageStats(): Promise<StorageStats> {
  try {
    const report = await estimateStorageUsage();
    return {
      sessionCount: report.sessionCount,
      workflowCount: report.workflowCount,
      estimatedBytes: report.browserUsageBytes ?? report.estimatedBytes,
      quotaBytes: report.browserQuotaBytes ?? 50 * 1024 * 1024
    };
  } catch {
    return {
      sessionCount: 0,
      workflowCount: 0,
      estimatedBytes: 0,
      quotaBytes: 50 * 1024 * 1024
    };
  }
}

// ---------------------------------------------------------------------------
// Custom Workflows Persistence (`src/storage/`)
// ---------------------------------------------------------------------------

export async function listCustomWorkflows(): Promise<WorkflowDefinition[]> {
  try {
    return await listStoredWorkflows();
  } catch {
    return [];
  }
}

export async function saveCustomWorkflow(
  workflow: WorkflowDefinition
): Promise<WorkflowDefinition[]> {
  await saveStoredCustomWorkflow(workflow);
  return listCustomWorkflows();
}

export async function deleteCustomWorkflow(id: string): Promise<WorkflowDefinition[]> {
  await deleteStoredWorkflow(id);
  return listCustomWorkflows();
}

// ---------------------------------------------------------------------------
// Local Cleaning & Quality (`src/engine/cleaner/`)
// ---------------------------------------------------------------------------

export function buildCleaningRulesFromToggles(toggles: CleaningToggleState): CleaningRuleConfig[] {
  const rules: CleaningRuleConfig[] = [];
  if (toggles.trimWhitespace) {
    rules.push({ id: 'rule-trim', type: 'trim-whitespace', enabled: true, targetFields: '*' });
    rules.push({ id: 'rule-collapse', type: 'collapse-spaces', enabled: true, targetFields: '*' });
  }
  if (toggles.normalizeCurrency) {
    rules.push({ id: 'rule-currency', type: 'normalize-currency', enabled: true, targetFields: '*' });
  }
  if (toggles.normalizeDates) {
    rules.push({ id: 'rule-dates', type: 'normalize-date', enabled: true, targetFields: '*' });
  }
  if (toggles.extractUrls) {
    rules.push({ id: 'rule-urls', type: 'extract-url', enabled: true, targetFields: '*' });
  }
  if (toggles.normalizePhones) {
    rules.push({ id: 'rule-phones', type: 'normalize-phone', enabled: true, targetFields: '*' });
  }
  if (toggles.removeEmptyRows) {
    rules.push({ id: 'rule-empty', type: 'remove-empty-rows', enabled: true, targetFields: '*' });
  }
  if (toggles.deduplicate) {
    rules.push({ id: 'rule-dedup', type: 'deduplicate', enabled: true, targetFields: '*' });
  }
  return rules;
}

export function cleanRecordsLocal(
  records: ExtractedRecord[],
  fields: FieldSchema[],
  toggles: CleaningToggleState
): { records: ExtractedRecord[]; quality: DataQualitySummary } {
  const result = cleanWithToggles(records, {
    fields,
    trimAndCollapseWhitespace: toggles.trimWhitespace,
    normalizeCurrency: toggles.normalizeCurrency,
    normalizeDates: toggles.normalizeDates,
    normalizeUrls: toggles.extractUrls,
    normalizePhones: toggles.normalizePhones,
    removeEmptyRows: toggles.removeEmptyRows,
    deduplicate: toggles.deduplicate
  });
  return {
    records: result.records,
    quality: result.qualitySummary
  };
}

// ---------------------------------------------------------------------------
// Multi-Format Export (`src/export/`)
// ---------------------------------------------------------------------------

export function resolveFilenamePattern(
  pattern: string,
  domain: string,
  format: ExportFormat
): string {
  return renderExportFilename(pattern || 'crawlora_{domain}_{date}', format, {
    domain: domain || 'page'
  });
}

function appendExtraExportColumns(
  records: ExtractedRecord[],
  fields: FieldSchema[],
  options: ExportOptions,
  extra?: { includeSourceUrl?: boolean; includeTimestamps?: boolean }
): { records: ExtractedRecord[]; fields: FieldSchema[]; selectedFields: string[] | undefined } {
  const baseFields = [...fields];
  const baseSelected = options.selectedFields ? [...options.selectedFields] : undefined;

  if (!extra?.includeSourceUrl && !extra?.includeTimestamps) {
    return { records, fields: baseFields, selectedFields: baseSelected };
  }

  if (extra.includeSourceUrl) {
    baseFields.push({
      id: '__export_source_url',
      name: 'Source URL',
      key: '__source_url',
      selector: '',
      attribute: 'href',
      dataType: 'url',
      sampleValues: [],
      confidence: 1,
      nullable: true,
      enabled: true
    });
    if (baseSelected) baseSelected.push('__source_url');
  }

  if (extra.includeTimestamps) {
    baseFields.push({
      id: '__export_extracted_at',
      name: 'Extracted At',
      key: '__extracted_at',
      selector: '',
      attribute: 'text',
      dataType: 'date',
      sampleValues: [],
      confidence: 1,
      nullable: true,
      enabled: true
    });
    if (baseSelected) baseSelected.push('__extracted_at');
  }

  const enrichedRecords = records.map((rec) => ({
    ...rec,
    values: {
      ...rec.values,
      ...(extra.includeSourceUrl ? { __source_url: rec.sourceUrl } : {}),
      ...(extra.includeTimestamps ? { __extracted_at: new Date(rec.extractedAt).toISOString() } : {})
    }
  }));

  return { records: enrichedRecords, fields: baseFields, selectedFields: baseSelected };
}

export function buildExportPreviewText(
  records: ExtractedRecord[],
  fields: FieldSchema[],
  options: ExportOptions,
  extra?: { includeSourceUrl?: boolean; includeTimestamps?: boolean; domain?: string }
): string {
  const enriched = appendExtraExportColumns(records, fields, options, extra);
  const extended: ExtendedExportOptions = {
    ...options,
    selectedFields: enriched.selectedFields,
    domain: extra?.domain
  };
  return generateExportPreview(enriched.records, enriched.fields, extended, 15).previewText;
}

export async function triggerDownload(
  records: ExtractedRecord[],
  fields: FieldSchema[],
  options: ExportOptions,
  extra?: { includeSourceUrl?: boolean; includeTimestamps?: boolean; domain?: string }
): Promise<ExportResult> {
  const enriched = appendExtraExportColumns(records, fields, options, extra);
  const extended: ExtendedExportOptions = {
    ...options,
    selectedFields: enriched.selectedFields,
    domain: extra?.domain
  };
  const artifact = await exportData(enriched.records, enriched.fields, extended);
  const downloaded = await downloadExportArtifact(artifact);
  if (!downloaded) {
    return {
      ...artifact,
      success: false,
      error: 'Failed to initiate browser download.'
    };
  }
  return artifact;
}

export async function triggerMultiTableDownload(
  tables: ExportTableInput[],
  options: ExportOptions,
  combineMode: 'single-workbook' | 'separate-files',
  extra?: { includeSourceUrl?: boolean; includeTimestamps?: boolean; domain?: string }
): Promise<ExportResult> {
  const enrichedTables = tables.map((t) => {
    const enriched = appendExtraExportColumns(t.records, t.fields, options, extra);
    return { ...t, records: enriched.records, fields: enriched.fields };
  });
  const artifacts = await exportMultiTable(enrichedTables, {
    ...options,
    combineMode,
    domain: extra?.domain
  });
  let totalRows = 0;
  let totalBytes = 0;
  for (const artifact of artifacts) {
    await downloadExportArtifact(artifact);
    totalRows += artifact.rowCount;
    totalBytes += artifact.byteSize;
  }
  const first = artifacts[0];
  return {
    success: artifacts.length > 0,
    format: options.format,
    filename:
      artifacts.length === 1
        ? first?.filename ?? options.filename
        : `${artifacts.length} files exported`,
    rowCount: totalRows,
    byteSize: totalBytes,
    mimeType: first?.mimeType ?? 'application/octet-stream'
  };
}
