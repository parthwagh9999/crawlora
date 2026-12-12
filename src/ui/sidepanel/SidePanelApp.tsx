import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Crosshair,
  Download,
  Eye,
  LayoutDashboard,
  Moon,
  Play,
  Search,
  Settings,
  Sun,
  Table2,
  Workflow
} from 'lucide-react';
import type {
  ActiveTabInfo,
  DataQualitySummary,
  DetectedTable,
  DiscoveredFieldCandidate,
  ExtractedRecord,
  ExtractionConfig,
  ExtractionProgress,
  ExtractionSession,
  FieldSchema,
  PageInspectionResult,
  SelectorPickMode,
  SelectorPickResult,
  SessionSummary,
  WorkflowDefinition
} from '@/types';
import {
  DEFAULT_EXTENDED_SETTINGS,
  SIDEPANEL_NAV_ITEMS,
  type CleaningToggleState,
  type ExtendedSettings,
  type PageEntityItem,
  type SidePanelViewId,
  type StorageStats
} from '@/ui/types/navigation';
import { useTheme } from '@/ui/hooks/useTheme';
import { useChromeMessages } from '@/ui/hooks/useChromeMessages';
import {
  clearAllSessions,
  clearPageHighlights,
  cleanRecordsLocal,
  deleteCustomWorkflow,
  deleteSession,
  discoverAdditionalTableFields,
  extractTablePreviewRows,
  getActiveTab,
  getSession,
  getStorageStats,
  highlightPageElement,
  inspectActivePage,
  listCustomWorkflows,
  listSessions,
  loadSettings,
  openDataViewerWindow,
  pauseExtractionRun,
  resetAllSettings,
  resumeExtractionRun,
  saveCustomWorkflow,
  saveSession,
  saveSettings,
  startElementPicker,
  startExtractionRun,
  stopElementPicker,
  stopExtractionRun,
  stopNextPageExtraction
} from '@/ui/services/bridge';
import { BUILT_IN_WORKFLOWS_CATALOG, matchWorkflowsForUrl } from '@/ui/services/workflows-catalog';
import {
  buildConfigFromPicker,
  buildConfigFromTable,
  createEmptyConfig,
  entityRowsToRecords
} from '@/ui/utils/page-analysis';
import { BrandMark } from '@/ui/components/BrandMark';
import { HoverHelpProvider } from '@/ui/components/HoverHelpProvider';
import { OverviewView } from '@/ui/views/OverviewView';
import { FindDataView } from '@/ui/views/FindDataView';
import { TablesView } from '@/ui/views/TablesView';
import { ElementsView } from '@/ui/views/ElementsView';
import { WorkflowsView } from '@/ui/views/WorkflowsView';
import { ExtractionView } from '@/ui/views/ExtractionView';
import { DataPreviewView } from '@/ui/views/DataPreviewView';
import { HistoryView } from '@/ui/views/HistoryView';
import { ExportsView } from '@/ui/views/ExportsView';
import { SettingsView } from '@/ui/views/SettingsView';

const VIEW_ICONS: Record<SidePanelViewId, React.ReactNode> = {
  overview: <LayoutDashboard className="h-3.5 w-3.5" />,
  'find-data': <Search className="h-3.5 w-3.5" />,
  tables: <Table2 className="h-3.5 w-3.5" />,
  elements: <Crosshair className="h-3.5 w-3.5" />,
  workflows: <Workflow className="h-3.5 w-3.5" />,
  extraction: <Play className="h-3.5 w-3.5" />,
  preview: <Eye className="h-3.5 w-3.5" />,
  history: <Clock className="h-3.5 w-3.5" />,
  exports: <Download className="h-3.5 w-3.5" />,
  settings: <Settings className="h-3.5 w-3.5" />
};

export const SidePanelApp: React.FC = () => {
  const [activeView, setActiveView] = useState<SidePanelViewId>('overview');
  const [settings, setSettings] = useState<ExtendedSettings>(DEFAULT_EXTENDED_SETTINGS);
  const effectiveTheme = useTheme(settings.theme);

  const [activeTab, setActiveTab] = useState<ActiveTabInfo | null>(null);
  const activeTabRef = useRef<ActiveTabInfo | null>(null);
  activeTabRef.current = activeTab;
  const [inspection, setInspection] = useState<PageInspectionResult | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);
  const [inspectionError, setInspectionError] = useState<string | null>(null);
  const [includeHidden, setIncludeHidden] = useState(false);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);

  const [pickerActive, setPickerActive] = useState(false);
  const [pickerMode, setPickerMode] = useState<SelectorPickMode>('row');
  const [isRepeatingMode, setIsRepeatingMode] = useState(true);
  const [pickerResult, setPickerResult] = useState<SelectorPickResult | null>(null);
  const [pickingForTableId, setPickingForTableId] = useState<string | null>(null);

  const [discoveredByTable, setDiscoveredByTable] = useState<Record<string, DiscoveredFieldCandidate[]>>({});
  const [discoveringTableId, setDiscoveringTableId] = useState<string | null>(null);
  const [discoverErrorByTable, setDiscoverErrorByTable] = useState<Record<string, string | null>>({});
  const [loadingPreviewTableId, setLoadingPreviewTableId] = useState<string | null>(null);

  const inspectionRef = useRef<PageInspectionResult | null>(null);
  inspectionRef.current = inspection;

  const [config, setConfig] = useState<ExtractionConfig>(() =>
    createEmptyConfig(DEFAULT_EXTENDED_SETTINGS)
  );
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [progress, setProgress] = useState<ExtractionProgress | null>(null);
  const [rawRecords, setRawRecords] = useState<ExtractedRecord[]>([]);

  const [cleaningToggles, setCleaningToggles] = useState<CleaningToggleState>({
    deduplicate: true,
    trimWhitespace: true,
    normalizeCurrency: true,
    normalizeDates: true,
    extractUrls: true,
    normalizePhones: true,
    removeEmptyRows: true
  });

  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [customWorkflows, setCustomWorkflows] = useState<WorkflowDefinition[]>([]);
  const [storageStats, setStorageStats] = useState<StorageStats>({
    sessionCount: 0,
    workflowCount: 0,
    estimatedBytes: 0,
    quotaBytes: 50 * 1024 * 1024
  });

  const refreshHistoryAndStats = useCallback(async () => {
    const [sessList, stats, customWfs] = await Promise.all([
      listSessions(),
      getStorageStats(),
      listCustomWorkflows()
    ]);
    setSessions(sessList);
    setStorageStats(stats);
    setCustomWorkflows(customWfs);
  }, []);

  const runInspect = useCallback(
    async (highlightTables = false, openViewerOnSuccess = false) => {
      setIsInspecting(true);
      setInspectionError(null);
      try {
        const tabRes = await getActiveTab();
        if (tabRes.ok && tabRes.data) {
          setActiveTab(tabRes.data);
        }

        const res = await inspectActivePage({
          tabId: tabRes.data?.tabId,
          includeHidden,
          maxPreviewRows: Math.max(settings.maxPreviewRows, 30)
        });

        if (!res.ok || !res.data) {
          setInspection(null);
          setInspectionError(res.error ?? 'Failed to inspect active page.');
          return;
        }

        setInspection(res.data);
        const siteMatches = matchWorkflowsForUrl(res.data.url, [...customWorkflows, ...BUILT_IN_WORKFLOWS_CATALOG]);
        const siteWorkflow = siteMatches[0] ?? null;
        const recTable =
          res.data.tables.find((t) => t.id === res.data!.recommendedTableId) ?? res.data.tables[0];

        if (siteWorkflow && (!recTable || (recTable.sourceKind !== 'html-table' && siteWorkflow.isBuiltIn))) {
          setConfig({
            id: `cfg-wf-${Date.now()}`,
            name: siteWorkflow.name,
            targetUrl: res.data.url,
            containerSelector: siteWorkflow.config.containerSelector,
            rowSelector: siteWorkflow.config.rowSelector,
            fields: siteWorkflow.config.fields.map((f) => ({ ...f })),
            pagination: { ...siteWorkflow.config.pagination },
            expandSelector: siteWorkflow.config.expandSelector,
            includeHiddenColumns: siteWorkflow.config.includeHiddenColumns,
            deduplicateRows: siteWorkflow.config.deduplicateRows,
            maxRecords: siteWorkflow.config.maxRecords ?? settings.defaultMaxRecords,
            waitAfterActionMs: siteWorkflow.config.waitAfterActionMs,
            timeoutMs: siteWorkflow.config.timeoutMs,
            cleaningRules: [...siteWorkflow.config.cleaningRules],
            workflowId: siteWorkflow.id
          });
        } else if (recTable) {
          setSelectedTableId(recTable.id);
          setConfig(buildConfigFromTable(recTable, res.data, settings, includeHidden));
        }

        if (highlightTables) {
          await highlightPageElement({
            tabId: tabRes.data?.tabId,
            selector: '__NEXORA_FIND_TABLES__'
          });
        } else if (recTable && settings.highlightDetectedTables) {
          await highlightPageElement({
            tabId: tabRes.data?.tabId,
            selector: recTable.selector,
            rowSelector: recTable.rowSelector,
            fields: recTable.fields,
            label: recTable.label,
            scrollIntoView: false
          });
        }

        if (openViewerOnSuccess) {
          await openDataViewerWindow({
            tabId: tabRes.data?.tabId,
            tableId: recTable?.id,
            inspection: res.data
          });
        }
      } finally {
        setIsInspecting(false);
      }
    },
    [customWorkflows, includeHidden, settings]
  );

  // Initial load
  useEffect(() => {
    let mounted = true;
    void (async () => {
      const loaded = await loadSettings();
      if (!mounted) return;
      setSettings(loaded);
      setCleaningToggles((prev) => ({
        ...prev,
        trimWhitespace: loaded.autoCleanWhitespace,
        deduplicate: loaded.autoDeduplicate
      }));

      await refreshHistoryAndStats();

      const tabRes = await getActiveTab();
      if (!mounted) return;
      if (tabRes.ok && tabRes.data) {
        setActiveTab(tabRes.data);
      }

      // Check if popup requested a specific initial action or session preview
      let pendingAction: string | null = null;
      let pendingSession: { sessionId: string; view?: SidePanelViewId } | null = null;
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        try {
          const pending = await chrome.storage.local.get([
            'nexora_pending_action',
            'nexora_pending_session'
          ]);
          if (typeof pending.nexora_pending_action === 'string') {
            pendingAction = pending.nexora_pending_action;
            await chrome.storage.local.remove('nexora_pending_action');
          }
          if (
            pending.nexora_pending_session &&
            typeof (pending.nexora_pending_session as { sessionId?: unknown }).sessionId === 'string'
          ) {
            pendingSession = pending.nexora_pending_session as {
              sessionId: string;
              view?: SidePanelViewId;
            };
            await chrome.storage.local.remove('nexora_pending_session');
          }
        } catch {
          // Ignore
        }
      }

      if (pendingSession) {
        await loadSessionIntoWorkspace(pendingSession.sessionId, pendingSession.view ?? 'preview');
      } else if (pendingAction === 'find-tables') {
        setActiveView('tables');
        await runInspect(true);
      } else if (pendingAction === 'select-element') {
        setActiveView('elements');
        setPickerActive(true);
        await startElementPicker('row', tabRes.data?.tabId);
      } else if (pendingAction === 'auto-detect' || loaded.autoDetectOnOpen) {
        await runInspect(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  // Keep active tab synced when switching tabs or navigating in Chrome
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.tabs) return;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const handleTabEvent = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void (async () => {
          const tabRes = await getActiveTab();
          if (tabRes.ok && tabRes.data) {
            const nextTab = tabRes.data;
            const prevTab = activeTabRef.current;
            const didChange = prevTab?.tabId !== nextTab.tabId || prevTab?.url !== nextTab.url;
            activeTabRef.current = nextTab;
            setActiveTab(nextTab);
            if (didChange && progress?.status !== 'running' && progress?.status !== 'paused') {
              setInspectionError(null);
              if (settings.autoDetectOnOpen) {
                void runInspect(false);
              }
            }
          }
        })();
      }, 250);
    };

    const handleStorageAction = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string
    ) => {
      if (area !== 'local') return;
      if (changes.nexora_pending_session?.newValue) {
        const ps = changes.nexora_pending_session.newValue as {
          sessionId?: string;
          view?: SidePanelViewId;
        };
        void chrome.storage.local.remove('nexora_pending_session');
        if (ps.sessionId) {
          void loadSessionIntoWorkspace(ps.sessionId, ps.view ?? 'preview');
        }
      }
      if (!changes.nexora_pending_action?.newValue) return;
      const action = String(changes.nexora_pending_action.newValue);
      void chrome.storage.local.remove('nexora_pending_action');
      if (action === 'find-tables') {
        setActiveView('tables');
        void runInspect(true);
      } else if (action === 'select-element') {
        setActiveView('elements');
        setPickerActive(true);
        void getActiveTab().then((res) => startElementPicker('row', res.data?.tabId));
      } else if (action === 'auto-detect') {
        setActiveView('overview');
        void runInspect(false);
      }
    };

    const handleTabUpdated = (_tabId: number, info: chrome.tabs.TabChangeInfo) => {
      if (info.status === 'complete' || info.url) handleTabEvent();
    };

    chrome.tabs.onActivated?.addListener(handleTabEvent);
    chrome.tabs.onRemoved?.addListener(handleTabEvent);
    chrome.tabs.onUpdated?.addListener(handleTabUpdated);
    chrome.storage?.onChanged?.addListener(handleStorageAction);

    return () => {
      if (timer) clearTimeout(timer);
      chrome.tabs.onActivated?.removeListener(handleTabEvent);
      chrome.tabs.onRemoved?.removeListener(handleTabEvent);
      chrome.tabs.onUpdated?.removeListener(handleTabUpdated);
      chrome.storage?.onChanged?.removeListener(handleStorageAction);
    };
  }, [progress?.status, runInspect, settings.autoDetectOnOpen]);

  // Live runtime message listener
  useChromeMessages(
    useCallback(
      (msg) => {
        switch (msg.type) {
          case 'NEXORA_INSPECT_RESULT':
            setInspection(msg.payload);
            break;
          case 'NEXORA_PICKER_RESULT': {
            if (msg.payload.targetTableId && inspectionRef.current) {
              const targetTbl = inspectionRef.current.tables.find(
                (t) => t.id === msg.payload.targetTableId
              );
              if (targetTbl) {
                const rawName = (msg.payload.suggestedName || msg.payload.tagName || 'Picked Field').trim();
                const baseKey = rawName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'picked_field';
                const newField: FieldSchema = {
                  id: `pick_${baseKey}_${Date.now().toString(36).slice(-4)}`,
                  name: rawName,
                  key: baseKey,
                  selector: msg.payload.relativeSelector || msg.payload.selector,
                  attribute: msg.payload.suggestedAttribute || 'text',
                  ...(msg.payload.suggestedDataAttribute ? { dataAttribute: msg.payload.suggestedDataAttribute } : {}),
                  dataType: msg.payload.suggestedDataType || 'text',
                  sampleValues: msg.payload.sampleText ? [msg.payload.sampleText] : [],
                  confidence: 0.94,
                  nullable: true,
                  enabled: true
                };
                void addFieldsHandlerRef.current?.(targetTbl, [newField]);
                setPickingForTableId(null);
                setPickerActive(false);
                void stopElementPicker(activeTabRef.current?.tabId);
                break;
              }
            }
            setPickerResult(msg.payload);
            setPickerActive(false);
            setPickingForTableId(null);
            setActiveView('elements');
            break;
          }
          case 'NEXORA_EXTRACTION_PROGRESS':
            setProgress((prev) => {
              if (
                prev &&
                prev.sessionId === msg.payload.sessionId &&
                prev.status === 'cancelled' &&
                msg.payload.status === 'running'
              ) {
                return prev;
              }
              return msg.payload;
            });
            break;
          case 'NEXORA_EXTRACTION_BATCH':
            setRawRecords((prev) => [...prev, ...msg.payload.records]);
            break;
          case 'NEXORA_EXTRACTION_COMPLETE':
            setProgress(msg.payload.progress);
            if (msg.payload.records.length > 0) {
              setRawRecords((prev) => {
                const seen = new Set(prev.map((r) => JSON.stringify(r.values)));
                const merged = [...prev];
                for (const rec of msg.payload.records) {
                  const sig = JSON.stringify(rec.values);
                  if (!seen.has(sig)) {
                    seen.add(sig);
                    merged.push({ ...rec, rowIndex: merged.length });
                  }
                }
                return merged;
              });
            }
            if (msg.payload.progress.status !== 'running') {
              void refreshHistoryAndStats();
            }
            break;
          case 'NEXORA_EXTRACTION_ERROR':
            setProgress((prev) =>
              prev
                ? { ...prev, status: 'error', error: msg.payload.error }
                : {
                    sessionId: msg.payload.sessionId,
                    status: 'error',
                    currentPage: 1,
                    maxPages: config.pagination.maxPages,
                    recordsExtracted: rawRecords.length,
                    uniqueRecords: rawRecords.length,
                    duplicatesSkipped: 0,
                    elapsedMs: 0,
                    currentAction: 'Error encountered',
                    error: msg.payload.error
                  }
            );
            void refreshHistoryAndStats();
            break;
        }
      },
      [config.pagination.maxPages, rawRecords.length, refreshHistoryAndStats]
    )
  );

  // Derived cleaned records + quality summary
  const cleanedBundle = useMemo((): {
    records: ExtractedRecord[];
    quality: DataQualitySummary | null;
  } => {
    if (rawRecords.length === 0) {
      return { records: [], quality: null };
    }
    return cleanRecordsLocal(rawRecords, config.fields, cleaningToggles);
  }, [rawRecords, config.fields, cleaningToggles]);

  const allWorkflows = useMemo(
    () => [...customWorkflows, ...BUILT_IN_WORKFLOWS_CATALOG],
    [customWorkflows]
  );

  const matchedWorkflow = useMemo(() => {
    const url = activeTab?.url || inspection?.url || '';
    return matchWorkflowsForUrl(url, allWorkflows)[0] ?? null;
  }, [activeTab?.url, inspection?.url, allWorkflows]);

  const selectedTable = useMemo(
    () => inspection?.tables.find((t) => t.id === selectedTableId) ?? inspection?.tables[0] ?? null,
    [inspection, selectedTableId]
  );

  const handleToggleTheme = async () => {
    const nextTheme = effectiveTheme === 'dark' ? 'light' : 'dark';
    const updated = await saveSettings({ theme: nextTheme });
    setSettings(updated);
  };

  const handleStartExtraction = async (overrideConfig?: ExtractionConfig) => {
    const targetConfig = overrideConfig ?? config;
    const sessionId = `sess-${Date.now()}`;
    setActiveSessionId(sessionId);
    setRawRecords([]);
    setProgress({
      sessionId,
      status: 'running',
      currentPage: 1,
      maxPages: targetConfig.pagination.maxPages,
      recordsExtracted: 0,
      uniqueRecords: 0,
      duplicatesSkipped: 0,
      elapsedMs: 0,
      currentAction: 'Initializing extraction...'
    });
    setActiveView('extraction');

    const freshTab = await getActiveTab();
    const targetTabId = freshTab.ok && freshTab.data ? freshTab.data.tabId : activeTab?.tabId;
    if (freshTab.ok && freshTab.data) {
      setActiveTab(freshTab.data);
    }

    const res = await startExtractionRun({
      tabId: targetTabId,
      sessionId,
      config: targetConfig
    });

    if (!res.ok) {
      setProgress((prev) =>
        prev
          ? {
              ...prev,
              status: 'error',
              error: res.error ?? 'Failed to start extraction on active tab.'
            }
          : null
      );
    }
  };

  const handleExtractTable = async (table: DetectedTable) => {
    setSelectedTableId(table.id);
    const nextCfg = buildConfigFromTable(table, inspection, settings, includeHidden);
    setConfig(nextCfg);
    await handleStartExtraction(nextCfg);
  };

  const handleExtractAllTables = async () => {
    if (!inspection || inspection.tables.length === 0) return;
    const now = Date.now();
    const combinedFields = inspection.tables.flatMap((t) => t.fields);
    const combinedRecords: ExtractedRecord[] = inspection.tables.flatMap((t, tIdx) =>
      t.previewRows.map((row, rIdx) => ({
        id: `all-tbl-${tIdx}-${rIdx}`,
        rowIndex: rIdx,
        pageIndex: tIdx,
        sourceUrl: inspection.url,
        extractedAt: now,
        values: { ...row }
      }))
    );

    if (combinedRecords.length > 0) {
      setConfig((prev) => ({
        ...prev,
        name: `All Tables (${inspection.domain})`,
        fields: combinedFields
      }));
      setRawRecords(combinedRecords);
      setActiveView('preview');
    } else {
      const first = inspection.tables[0];
      if (first) await handleExtractTable(first);
    }
  };

  const handleQuickExportTable = (table: DetectedTable) => {
    const rows: ExtractedRecord[] = table.previewRows.map((r, idx) => ({
      id: `${table.id}-quick-${idx}`,
      rowIndex: idx,
      pageIndex: 0,
      sourceUrl: inspection?.url ?? '',
      extractedAt: Date.now(),
      values: { ...r }
    }));
    setConfig(buildConfigFromTable(table, inspection, settings, includeHidden));
    setRawRecords(rows);
    setActiveView('exports');
  };

  const handleLoadEntity = (entity: PageEntityItem, targetView: SidePanelViewId) => {
    const sourceUrl = inspection?.url ?? activeTab?.url ?? '';
    const rows = entityRowsToRecords(entity, sourceUrl);
    setConfig({
      ...createEmptyConfig(settings),
      name: `${entity.label} (${inspection?.domain ?? 'page'})`,
      targetUrl: sourceUrl,
      fields: entity.fields
    });
    setRawRecords(rows);
    setActiveView(targetView);
  };

  const handleAddFieldsToTable = useCallback(
    async (table: DetectedTable, incomingFields: FieldSchema[]) => {
      const currentInspection = inspectionRef.current;
      if (!currentInspection || incomingFields.length === 0) return;

      const latestTable =
        currentInspection.tables.find((t) => t.id === table.id) ?? table;
      const usedKeys = new Set(latestTable.fields.map((f) => f.key));
      const usedNames = new Set(latestTable.fields.map((f) => f.name.trim().toLowerCase()));

      const sanitizedAdditions: FieldSchema[] = incomingFields.map((fld, idx) => {
        let key = fld.key || `field_${latestTable.fields.length + idx + 1}`;
        let name = fld.name || `Field ${latestTable.fields.length + idx + 1}`;
        let suffix = 2;
        while (usedKeys.has(key) || usedNames.has(name.toLowerCase())) {
          key = `${fld.key || 'field'}_${suffix}`;
          name = `${fld.name || 'Field'} ${suffix}`;
          suffix += 1;
        }
        usedKeys.add(key);
        usedNames.add(name.toLowerCase());
        return {
          ...fld,
          id: fld.id || `added_${key}_${Date.now().toString(36).slice(-4)}`,
          key,
          name,
          enabled: true
        };
      });

      const mergedFields = [...latestTable.fields, ...sanitizedAdditions];
      let refreshedPreviewRows = latestTable.previewRows;

      const tabRes = await getActiveTab();
      const targetTabId = tabRes.ok && tabRes.data ? tabRes.data.tabId : activeTabRef.current?.tabId;
      const previewRes = await extractTablePreviewRows({
        tabId: targetTabId,
        containerSelector: latestTable.selector,
        rowSelector: latestTable.rowSelector,
        fields: mergedFields,
        includeHidden: true,
        maxRows: Math.max(10, latestTable.previewRows.length)
      });
      if (previewRes.ok && Array.isArray(previewRes.data) && previewRes.data.length > 0) {
        const extractedRows = previewRes.data;
        const maxLen = Math.max(latestTable.previewRows.length, extractedRows.length);
        refreshedPreviewRows = Array.from({ length: maxLen }, (_, idx) => {
          const prevRow = latestTable.previewRows[idx] ?? {};
          const nextRow = extractedRows[idx] ?? {};
          const mergedRow: Record<string, string> = {};
          for (const field of mergedFields) {
            const existingVal = prevRow[field.key] ?? '';
            const extractedVal = nextRow[field.key] ?? '';
            mergedRow[field.key] = existingVal || extractedVal;
          }
          return mergedRow;
        });
      }

      const addedIds = new Set(incomingFields.map((f) => f.id));
      setDiscoveredByTable((prev) => ({
        ...prev,
        [table.id]: (prev[table.id] ?? []).filter((c) => !addedIds.has(c.id))
      }));

      setInspection((prev) => {
        if (!prev) return prev;
        const updatedTables = prev.tables.map((t) =>
          t.id === table.id
            ? {
                ...t,
                fields: mergedFields,
                columnCount: mergedFields.length,
                previewRows: refreshedPreviewRows
              }
            : t
        );
        const nextInspection = { ...prev, tables: updatedTables };
        if (selectedTableId === table.id) {
          const updatedTarget = updatedTables.find((t) => t.id === table.id);
          if (updatedTarget) {
            setConfig(buildConfigFromTable(updatedTarget, nextInspection, settings, includeHidden));
            if (targetTabId !== undefined) {
              void highlightPageElement({
                tabId: targetTabId,
                selector: updatedTarget.selector,
                rowSelector: updatedTarget.rowSelector,
                fields: updatedTarget.fields,
                label: updatedTarget.label,
                scrollIntoView: false
              });
            }
          }
        }
        return nextInspection;
      });
    },
    [includeHidden, selectedTableId, settings]
  );

  const addFieldsHandlerRef = useRef<typeof handleAddFieldsToTable | null>(null);
  addFieldsHandlerRef.current = handleAddFieldsToTable;

  const handleDiscoverMoreFields = async (table: DetectedTable) => {
    setDiscoveringTableId(table.id);
    setDiscoverErrorByTable((prev) => ({ ...prev, [table.id]: null }));

    const tabRes = await getActiveTab();
    const targetTabId = tabRes.ok && tabRes.data ? tabRes.data.tabId : activeTabRef.current?.tabId;

    const res = await discoverAdditionalTableFields({
      tabId: targetTabId,
      tableId: table.id,
      containerSelector: table.selector,
      rowSelector: table.rowSelector,
      existingFields: table.fields,
      includeHidden
    });

    setDiscoveringTableId(null);
    if (res.ok && Array.isArray(res.data)) {
      setDiscoveredByTable((prev) => ({ ...prev, [table.id]: res.data! }));
    } else {
      setDiscoverErrorByTable((prev) => ({
        ...prev,
        [table.id]: res.error || 'Could not scan extra details from the active page.'
      }));
    }
  };

  const handlePickFieldForTable = async (table: DetectedTable) => {
    if (pickingForTableId === table.id) {
      setPickingForTableId(null);
      setPickerActive(false);
      await stopElementPicker(activeTabRef.current?.tabId);
      return;
    }

    setPickingForTableId(table.id);
    setPickerActive(true);
    const tabRes = await getActiveTab();
    const targetTabId = tabRes.ok && tabRes.data ? tabRes.data.tabId : activeTabRef.current?.tabId;
    await startElementPicker('field', targetTabId, table.selector, {
      rowSelector: table.rowSelector,
      targetTableId: table.id
    });
  };

  const handleLoadMorePreviewRows = async (table: DetectedTable, requestedCount: number) => {
    setLoadingPreviewTableId(table.id);
    const tabRes = await getActiveTab();
    const targetTabId = tabRes.ok && tabRes.data ? tabRes.data.tabId : activeTabRef.current?.tabId;
    const targetLimit = requestedCount === -1 ? Math.max(250, table.rowCount || 100) : requestedCount;

    const res = await extractTablePreviewRows({
      tabId: targetTabId,
      containerSelector: table.selector,
      rowSelector: table.rowSelector,
      fields: table.fields,
      includeHidden: true,
      maxRows: targetLimit
    });

    setLoadingPreviewTableId(null);
    if (res.ok && Array.isArray(res.data) && res.data.length > 0) {
      const extractedRows = res.data;
      setInspection((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          tables: prev.tables.map((t) => {
            if (t.id !== table.id) return t;
            const maxLen = Math.max(t.previewRows.length, extractedRows.length);
            const merged = Array.from({ length: maxLen }, (_, idx) => {
              const prevRow = t.previewRows[idx] ?? {};
              const nextRow = extractedRows[idx] ?? {};
              const rowOut: Record<string, string> = {};
              for (const field of t.fields) {
                rowOut[field.key] = prevRow[field.key] || nextRow[field.key] || '';
              }
              return rowOut;
            });
            return { ...t, previewRows: merged };
          })
        };
      });
    }
  };

  const handleToggleTableField = (tableId: string, fieldId: string) => {
    if (!inspection) return;
    const updatedTables = inspection.tables.map((t) =>
      t.id === tableId
        ? {
            ...t,
            fields: t.fields.map((f) => (f.id === fieldId ? { ...f, enabled: !f.enabled } : f))
          }
        : t
    );
    setInspection({ ...inspection, tables: updatedTables });
    if (selectedTableId === tableId) {
      const target = updatedTables.find((t) => t.id === tableId);
      if (target) {
        setConfig(buildConfigFromTable(target, inspection, settings, includeHidden));
        void highlightPageElement({
          tabId: activeTab?.tabId,
          selector: target.selector,
          rowSelector: target.rowSelector,
          fields: target.fields,
          label: target.label,
          scrollIntoView: false
        });
      }
    }
  };

  const handleLoadWorkflow = (wf: WorkflowDefinition, autoRun: boolean) => {
    const nextCfg: ExtractionConfig = {
      id: `cfg-wf-${Date.now()}`,
      name: wf.name,
      targetUrl: activeTab?.url ?? inspection?.url,
      containerSelector: wf.config.containerSelector,
      rowSelector: wf.config.rowSelector,
      fields: wf.config.fields.map((f) => ({ ...f })),
      pagination: { ...wf.config.pagination },
      expandSelector: wf.config.expandSelector,
      includeHiddenColumns: wf.config.includeHiddenColumns,
      deduplicateRows: wf.config.deduplicateRows,
      maxRecords: wf.config.maxRecords ?? settings.defaultMaxRecords,
      waitAfterActionMs: wf.config.waitAfterActionMs,
      timeoutMs: wf.config.timeoutMs,
      cleaningRules: [...wf.config.cleaningRules],
      workflowId: wf.id
    };
    setConfig(nextCfg);
    if (autoRun) {
      void handleStartExtraction(nextCfg);
    } else {
      setActiveView('extraction');
    }
  };

  const loadSessionIntoWorkspace = async (
    sessionId: string,
    targetView: SidePanelViewId,
    duplicateOnly = false
  ) => {
    const sess = await getSession(sessionId);
    if (!sess) return;
    if (duplicateOnly) {
      setConfig({ ...sess.config, id: `cfg-dup-${Date.now()}`, name: `${sess.config.name} (Copy)` });
      setActiveView('extraction');
      return;
    }
    setActiveSessionId(sess.id);
    setConfig(sess.config);
    setRawRecords(sess.records);
    setProgress(sess.progress);
    setActiveView(targetView);
  };

  return (
    <HoverHelpProvider>
    <div className="flex min-h-screen flex-col bg-[var(--nx-bg-canvas)] text-slate-900 dark:text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-slate-200/90 bg-gradient-to-r from-white via-indigo-50/35 to-sky-50/35 px-4 py-2.5 backdrop-blur dark:border-slate-800 dark:from-slate-950 dark:via-indigo-950/25 dark:to-slate-950">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandMark />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold tracking-tight text-slate-900 dark:text-white">
                CRAWLORA
              </span>
              {activeTab?.domain && (
                <span className="truncate rounded-full border border-indigo-200/80 bg-indigo-50/80 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/70 dark:text-indigo-200">
                  {activeTab.domain}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              void saveSettings({ advancedMode: !settings.advancedMode }).then((updated) =>
                setSettings(updated)
              );
            }}
            data-help={
              settings.advancedMode
                ? 'Switch to Simple Mode to hide technical selectors and keep the workspace clean.'
                : 'Switch to Pro Mode to inspect CSS selectors, DOM diagnostics, and custom XPath rules.'
            }
            data-help-title={settings.advancedMode ? 'Pro Mode Active' : 'Simple Mode Active'}
            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
              settings.advancedMode
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-200'
                : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
            }`}
          >
            {settings.advancedMode ? 'Pro Mode' : 'Simple Mode'}
          </button>
          <button
            type="button"
            onClick={handleToggleTheme}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            title={`Switch to ${effectiveTheme === 'dark' ? 'light' : 'dark'} theme`}
            aria-label="Toggle theme"
          >
            {effectiveTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setActiveView('settings')}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            title="Settings"
            aria-label="Open Settings"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Responsive Workspace Body: Compact Strip (<720px) + Left Rail (>=720px) */}
      <div className="flex flex-1 flex-col md:flex-row">
        {/* Narrow Mode Top Nav Strip */}
        <nav
          aria-label="Primary sections"
          className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-2 py-1.5 nx-scrollbar dark:border-slate-800 dark:bg-slate-950 md:hidden"
        >
          {SIDEPANEL_NAV_ITEMS.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                data-help={item.description}
                data-help-title={item.label}
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm dark:bg-indigo-500'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                {VIEW_ICONS[item.id]}
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>

        {/* Wide Mode Left Sidebar Rail */}
        <aside className="hidden w-52 shrink-0 border-r border-slate-200/90 bg-white/80 p-3 dark:border-slate-800 dark:bg-slate-950/90 md:block">
          <nav aria-label="Workspace navigation" className="space-y-0.5">
            {SIDEPANEL_NAV_ITEMS.map((item) => {
              const active = activeView === item.id;
              const badgeCount =
                item.id === 'tables'
                  ? inspection?.tables.length ?? 0
                  : item.id === 'preview'
                    ? cleanedBundle.records.length
                    : item.id === 'history'
                      ? sessions.length
                      : 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  data-help={item.description}
                  data-help-title={item.label}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition ${
                    active
                      ? 'bg-indigo-50/90 font-semibold text-indigo-700 ring-1 ring-indigo-200/80 dark:bg-indigo-950/60 dark:text-indigo-200 dark:ring-indigo-800/60'
                      : 'font-medium text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {VIEW_ICONS[item.id]}
                    <span>{item.label}</span>
                  </span>
                  {badgeCount > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                        active
                          ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                          : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Content Area */}
        <main className="flex-1 overflow-y-auto p-4 nx-scrollbar md:p-6">
          <div className="mx-auto max-w-4xl">
            {activeView === 'overview' && (
              <OverviewView
                activeTab={activeTab}
                inspection={inspection}
                isInspecting={isInspecting}
                inspectionError={inspectionError}
                matchedWorkflow={matchedWorkflow}
                advancedMode={settings.advancedMode}
                onAutoDetect={() => void runInspect(false, true)}
                onFindTables={() => {
                  setActiveView('tables');
                  void runInspect(true);
                }}
                onSelectElements={() => {
                  setActiveView('elements');
                  setPickerActive(true);
                  void getActiveTab().then((res) =>
                    startElementPicker(pickerMode, res.ok && res.data ? res.data.tabId : activeTab?.tabId)
                  );
                }}
                onStartScraping={() => void handleStartExtraction()}
                onExtractDetectedTable={(table) => void handleExtractTable(table)}
                onPopOutViewer={(tbl) =>
                  void openDataViewerWindow({
                    tabId: activeTab?.tabId,
                    tableId: tbl?.id ?? selectedTableId ?? undefined,
                    inspection: inspection ?? undefined
                  })
                }
                onNavigate={setActiveView}
              />
            )}

            {activeView === 'find-data' && (
              <FindDataView
                inspection={inspection}
                isInspecting={isInspecting}
                onRefreshInspect={() => void runInspect(false)}
                onLoadEntityIntoExtraction={(entity) => handleLoadEntity(entity, 'extraction')}
                onPreviewEntity={(entity) => handleLoadEntity(entity, 'preview')}
              />
            )}

            {activeView === 'tables' && (
              <TablesView
                inspection={inspection}
                selectedTableId={selectedTableId}
                includeHidden={includeHidden}
                isInspecting={isInspecting}
                discoveredByTable={discoveredByTable}
                discoveringTableId={discoveringTableId}
                discoverErrorByTable={discoverErrorByTable}
                pickingForTableId={pickingForTableId}
                loadingPreviewTableId={loadingPreviewTableId}
                onToggleIncludeHidden={(next) => setIncludeHidden(next)}
                onFindTables={() => void runInspect(true)}
                onSelectTable={(table) => {
                  setSelectedTableId(table.id);
                  if (inspection) {
                    setConfig(buildConfigFromTable(table, inspection, settings, includeHidden));
                  }
                  void highlightPageElement({
                    tabId: activeTab?.tabId,
                    selector: table.selector,
                    rowSelector: table.rowSelector,
                    fields: table.fields,
                    label: table.label,
                    scrollIntoView: false
                  });
                }}
                onHighlightTable={(table) => {
                  setSelectedTableId(table.id);
                  if (inspection) {
                    setConfig(buildConfigFromTable(table, inspection, settings, includeHidden));
                  }
                  void highlightPageElement({
                    tabId: activeTab?.tabId,
                    selector: table.selector,
                    rowSelector: table.rowSelector,
                    fields: table.fields,
                    label: table.label,
                    scrollIntoView: true
                  });
                }}
                onToggleFieldEnabled={handleToggleTableField}
                onExtractTable={(table) => void handleExtractTable(table)}
                onExtractAllTables={() => void handleExtractAllTables()}
                onQuickExportTable={handleQuickExportTable}
                onPopOutTable={(tbl) =>
                  void openDataViewerWindow({
                    tabId: activeTab?.tabId,
                    tableId: tbl.id,
                    inspection: inspection ?? undefined
                  })
                }
                onDiscoverMoreFields={(table) => void handleDiscoverMoreFields(table)}
                onPickFieldForTable={(table) => void handlePickFieldForTable(table)}
                onAddFieldsToTable={(table, newFields) =>
                  void handleAddFieldsToTable(table, newFields)
                }
                onLoadMorePreviewRows={(table, count) =>
                  void handleLoadMorePreviewRows(table, count)
                }
              />
            )}

            {activeView === 'elements' && (
              <ElementsView
                pickerActive={pickerActive}
                pickerMode={pickerMode}
                isRepeatingMode={isRepeatingMode}
                pickerResult={pickerResult}
                advancedMode={settings.advancedMode}
                onChangePickerMode={setPickerMode}
                onToggleRepeatingMode={setIsRepeatingMode}
                onStartPicker={() => {
                  setPickerActive(true);
                  void startElementPicker(
                    isRepeatingMode ? pickerMode : 'field',
                    activeTab?.tabId
                  );
                }}
                onStopPicker={() => {
                  setPickerActive(false);
                  void stopElementPicker(activeTab?.tabId);
                }}
                onHighlightMatch={() => {
                  if (!pickerResult) return;
                  void highlightPageElement({
                    tabId: activeTab?.tabId,
                    selector: pickerResult.selector,
                    scrollIntoView: true
                  });
                }}
                onUsePickedElement={() => {
                  if (!pickerResult) return;
                  const nextCfg = buildConfigFromPicker(
                    pickerResult,
                    isRepeatingMode,
                    inspection,
                    settings
                  );
                  setConfig(nextCfg);
                  setActiveView('extraction');
                }}
              />
            )}

            {activeView === 'workflows' && (
              <WorkflowsView
                currentUrl={activeTab?.url || inspection?.url || ''}
                builtInWorkflows={BUILT_IN_WORKFLOWS_CATALOG}
                customWorkflows={customWorkflows}
                currentConfig={config}
                onRunWorkflow={(wf) => handleLoadWorkflow(wf, true)}
                onLoadWorkflow={(wf) => handleLoadWorkflow(wf, false)}
                onSaveCustomWorkflow={(wf) => {
                  void saveCustomWorkflow(wf).then((updated) => {
                    setCustomWorkflows(updated);
                    void refreshHistoryAndStats();
                  });
                }}
                onDeleteCustomWorkflow={(id) => {
                  void deleteCustomWorkflow(id).then((updated) => {
                    setCustomWorkflows(updated);
                    void refreshHistoryAndStats();
                  });
                }}
                onImportWorkflowsJson={(list) => {
                  void (async () => {
                    for (const wf of list) {
                      await saveCustomWorkflow(wf);
                    }
                    await refreshHistoryAndStats();
                  })();
                }}
              />
            )}

            {activeView === 'extraction' && (
              <ExtractionView
                config={config}
                progress={progress}
                advancedMode={settings.advancedMode}
                selectedTable={selectedTable}
                partialRecordCount={rawRecords.length}
                onChangeConfig={setConfig}
                onStartExtraction={() => void handleStartExtraction()}
                onPauseExtraction={() => {
                  if (!activeSessionId) return;
                  setProgress((prev) =>
                    prev
                      ? { ...prev, status: 'paused', currentAction: 'Pausing extraction...' }
                      : prev
                  );
                  void pauseExtractionRun(activeSessionId, activeTab?.tabId).then((res) => {
                    if (res.ok) {
                      setProgress((prev) =>
                        prev && prev.status !== 'cancelled'
                          ? { ...prev, status: 'paused', currentAction: 'Paused by user' }
                          : prev
                      );
                    }
                  });
                }}
                onResumeExtraction={() => {
                  if (!activeSessionId) return;
                  setProgress((prev) =>
                    prev
                      ? { ...prev, status: 'running', currentAction: 'Resuming extraction...' }
                      : prev
                  );
                  void resumeExtractionRun(activeSessionId, activeTab?.tabId).then((res) => {
                    if (res.ok) {
                      setProgress((prev) =>
                        prev
                          ? { ...prev, status: 'running', currentAction: 'Resuming extraction...' }
                          : prev
                      );
                    }
                  });
                }}
                onStopExtraction={() => {
                  if (!activeSessionId) return;
                  setProgress((prev) =>
                    prev
                      ? {
                          ...prev,
                          status: 'cancelled',
                          estimatedRemainingMs: undefined,
                          currentAction: 'Stopped by user; partial records preserved'
                        }
                      : prev
                  );
                  void stopExtractionRun(activeSessionId, activeTab?.tabId);
                }}
                onStopNextPage={() => {
                  if (!activeSessionId) return;
                  setProgress((prev) =>
                    prev
                      ? {
                          ...prev,
                          currentAction: 'Stopping next page extraction (keeping records)...'
                        }
                      : prev
                  );
                  void stopNextPageExtraction(activeSessionId, activeTab?.tabId);
                }}
                onPreviewSampleRecords={() => {
                  if (!inspection) void runInspect(false);
                }}
                onViewCollectedData={() => setActiveView('preview')}
              />
            )}

            {activeView === 'preview' && (
              <DataPreviewView
                rawRecords={rawRecords}
                cleanedRecords={cleanedBundle.records}
                fields={config.fields}
                qualitySummary={cleanedBundle.quality}
                cleaningToggles={cleaningToggles}
                onUpdateCleaningToggles={setCleaningToggles}
                onGoToExports={() => setActiveView('exports')}
              />
            )}

            {activeView === 'history' && (
              <HistoryView
                sessions={sessions}
                storageStats={storageStats}
                confirmBeforeClear={settings.confirmBeforeClear}
                onReopenSession={(id) => void loadSessionIntoWorkspace(id, 'extraction')}
                onPreviewSession={(id) => void loadSessionIntoWorkspace(id, 'preview')}
                onReExportSession={(id) => void loadSessionIntoWorkspace(id, 'exports')}
                onDuplicateConfig={(id) => void loadSessionIntoWorkspace(id, 'extraction', true)}
                onResumeSession={(id) => {
                  void (async () => {
                    const sess = await getSession(id);
                    if (!sess) return;
                    setConfig(sess.config);
                    await handleStartExtraction(sess.config);
                  })();
                }}
                onDeleteSession={(id) => {
                  void deleteSession(id).then(() => refreshHistoryAndStats());
                }}
                onClearHistory={() => {
                  void clearAllSessions().then(() => refreshHistoryAndStats());
                }}
              />
            )}

            {activeView === 'exports' && (
              <ExportsView
                records={cleanedBundle.records.length > 0 ? cleanedBundle.records : rawRecords}
                fields={config.fields}
                tables={inspection?.tables ?? []}
                domain={activeTab?.domain || inspection?.domain || 'page'}
                defaultFormat={settings.defaultExportFormat}
                defaultFilenamePattern={settings.filenamePattern}
                defaultIncludeBom={settings.includeUtf8BomInCsv}
              />
            )}

            {activeView === 'settings' && (
              <SettingsView
                settings={settings}
                activeTabUrl={activeTab?.url}
                onUpdateSettings={(partial) => {
                  void saveSettings(partial).then(setSettings);
                }}
                onResetSettings={() => {
                  void resetAllSettings().then(setSettings);
                }}
              />
            )}
          </div>
        </main>
      </div>

      {/* Subtle footer helper for clearing page highlights */}
      {inspection && (
        <footer className="flex items-center justify-between border-t border-slate-200 bg-white px-3 py-1.5 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
          <span>
            {cleanedBundle.records.length > 0
              ? `${cleanedBundle.records.length} records in workspace`
              : `${inspection.tables.length} tables detected`}
          </span>
          <button
            type="button"
            onClick={() => void clearPageHighlights(activeTab?.tabId)}
            className="hover:text-indigo-600 dark:hover:text-indigo-400"
            data-help="Removes numbered table outlines and picker highlights from the active webpage."
            data-help-title="Clear Highlights"
          >
            Clear page highlights
          </button>
        </footer>
      )}
    </div>
    </HoverHelpProvider>
  );
};

// Keep saveSession referenced cleanly for future direct session snapshots
export type { ExtractionSession };
export { saveSession };
