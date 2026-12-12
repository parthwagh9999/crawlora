import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  BarChart3,
  Check,
  Columns3,
  Copy,
  Download,
  Globe,
  Highlighter,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  Moon,
  MoveHorizontal,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Sun,
  Trash2,
  WrapText,
  X
} from 'lucide-react';
import type {
  DetectedTable,
  DiscoveredFieldCandidate,
  ExportFormat,
  ExtractedRecord,
  ExtractionConfig,
  ExtractionProgress,
  FieldSchema,
  PageInspectionResult
} from '@/types';
import {
  DEFAULT_EXTENDED_SETTINGS,
  type CleaningToggleState,
  type ExtendedSettings
} from '@/ui/types/navigation';
import { useTheme } from '@/ui/hooks/useTheme';
import { useChromeMessages } from '@/ui/hooks/useChromeMessages';
import {
  cleanRecordsLocal,
  discoverAdditionalTableFields,
  extractTablePreviewRows,
  getActiveTab,
  highlightPageElement,
  inspectActivePage,
  loadSettings,
  saveSettings,
  startElementPicker,
  startExtractionRun,
  stopElementPicker,
  stopExtractionRun,
  stopNextPageExtraction,
  triggerDownload
} from '@/ui/services/bridge';
import { buildConfigFromTable, getTableConfidenceLabel } from '@/ui/utils/page-analysis';
import {
  getColumnTheme,
  getRowIndexBadgeClass,
  INDEX_CELL_CLASS,
  INDEX_HEADER_CLASS,
  TABLE_ROW_STRIPE_CLASS
} from '@/ui/utils/table-theme';
import { Badge } from '@/ui/components/Badge';
import { BrandMark } from '@/ui/components/BrandMark';
import { Button } from '@/ui/components/Button';
import { ColorizedTableCell } from '@/ui/components/ColorizedTableCell';
import { ColumnResizeHandle } from '@/ui/components/ColumnResizeHandle';
import { DetailEnrichPanel } from '@/ui/components/DetailEnrichPanel';
import { HoverHelpProvider } from '@/ui/components/HoverHelpProvider';
import { TableFieldFinderPanel } from '@/ui/components/TableFieldFinderPanel';
import {
  DETAIL_ENRICH_FIELD_DEFS,
  runDetailPageEnrichment,
  type EnrichFieldKey
} from '@/engine/detail-enricher';
import { useResizableColumns } from '@/ui/hooks/useResizableColumns';

export const VIEWER_STATE_KEY = 'nexora_viewer_state_v1';

export interface ViewerPayload {
  tabId?: number;
  selectedTableId?: string | null;
  inspection: PageInspectionResult;
}

const DEFAULT_CLEAN_TOGGLES: CleaningToggleState = {
  deduplicate: true,
  trimWhitespace: true,
  normalizeCurrency: true,
  normalizeDates: false,
  extractUrls: true,
  normalizePhones: true,
  removeEmptyRows: true
};

function previewRowsToRecords(table: DetectedTable, sourceUrl: string): ExtractedRecord[] {
  const now = Date.now();
  return table.previewRows.map((row, idx) => ({
    id: `${table.id}-pv-${idx}`,
    rowIndex: idx,
    pageIndex: 0,
    sourceUrl,
    extractedAt: now,
    values: { ...row },
    rawValues: { ...row }
  }));
}

export const ViewerApp: React.FC = () => {
  const [settings, setSettings] = useState<ExtendedSettings>(DEFAULT_EXTENDED_SETTINGS);
  const effectiveTheme = useTheme(settings.theme);

  const [targetTabId, setTargetTabId] = useState<number | undefined>(undefined);
  const [inspection, setInspection] = useState<PageInspectionResult | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [rawRecords, setRawRecords] = useState<ExtractedRecord[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Full / multi-page live extraction inside the viewer
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  activeSessionIdRef.current = activeSessionId;
  const [progress, setProgress] = useState<ExtractionProgress | null>(null);

  // Viewer table controls ("added functions")
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(new Set());
  const [showColumnMenu, setShowColumnMenu] = useState(false);
  const [compactMode, setCompactMode] = useState(true);
  const [wrapCells, setWrapCells] = useState(true);
  const [showCleaned, setShowCleaned] = useState(true);
  const [pageSize, setPageSize] = useState<number>(100);
  const [pageIndex, setPageIndex] = useState(0);
  const [isBodyCollapsed, setIsBodyCollapsed] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [showInsightsBar, setShowInsightsBar] = useState(true);
  const [showThumbnails, setShowThumbnails] = useState(true);
  const [quickFilter, setQuickFilter] = useState<'all' | 'has-price' | 'top-rated' | 'selected'>('all');
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(() => new Set());

  const [showEnrichPanel, setShowEnrichPanel] = useState(false);
  const [isEnrichingLinks, setIsEnrichingLinks] = useState(false);
  const [enrichProgressText, setEnrichProgressText] = useState<string | null>(null);
  const [enrichErrorText, setEnrichErrorText] = useState<string | null>(null);
  const enrichAbortRef = useRef<AbortController | null>(null);

  const [showMoreDetailsPanel, setShowMoreDetailsPanel] = useState(false);
  const [discoveredFields, setDiscoveredFields] = useState<DiscoveredFieldCandidate[]>([]);
  const [isDiscoveringFields, setIsDiscoveringFields] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const inspectionRef = useRef<PageInspectionResult | null>(null);
  inspectionRef.current = inspection;
  const selectedTableIdRef = useRef<string | null>(null);
  selectedTableIdRef.current = selectedTableId;
  const targetTabIdRef = useRef<number | undefined>(undefined);
  targetTabIdRef.current = targetTabId;
  const settingsRef = useRef<ExtendedSettings>(settings);
  settingsRef.current = settings;

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 2400);
  }, []);

  const loadFullSinglePageTable = useCallback(
    async (
      table: DetectedTable,
      insp: PageInspectionResult,
      tabId: number | undefined,
      loadedSettings: ExtendedSettings
    ) => {
      // Seed immediately with preview rows so UI appears instantaneously
      setRawRecords(previewRowsToRecords(table, insp.url));
      setPageIndex(0);
      setSortKey(null);
      setHiddenCols(new Set());

      if (tabId === undefined) return;
      const sid = `viewer-full-${Date.now()}`;
      setActiveSessionId(sid);
      const baseCfg = buildConfigFromTable(table, insp, loadedSettings, false);
      const singlePageCfg: ExtractionConfig = {
        ...baseCfg,
        maxRecords: Math.max(500, table.rowCount || 500),
        pagination: {
          ...baseCfg.pagination,
          mode: 'none',
          maxPages: 1
        }
      };
      await startExtractionRun({
        tabId,
        sessionId: sid,
        config: singlePageCfg
      });
    },
    []
  );

  // Initial load from URL query & chrome.storage.local
  useEffect(() => {
    let mounted = true;
    void (async () => {
      const loaded = await loadSettings();
      if (!mounted) return;
      setSettings(loaded);

      const params = new URLSearchParams(window.location.search);
      const qTabId = params.get('tabId');
      const qTableId = params.get('tableId');
      const parsedTabId = qTabId && /^\d+$/.test(qTabId) ? Number(qTabId) : undefined;

      let storedPayload: ViewerPayload | null = null;
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        try {
          const got = await chrome.storage.local.get(VIEWER_STATE_KEY);
          if (got[VIEWER_STATE_KEY]) {
            storedPayload = got[VIEWER_STATE_KEY] as ViewerPayload;
          }
        } catch {
          // Ignore storage read issue
        }
      }

      if (!mounted) return;

      if (storedPayload?.inspection) {
        const effTabId = parsedTabId ?? storedPayload.tabId;
        setTargetTabId(effTabId);
        setInspection(storedPayload.inspection);
        const rec =
          storedPayload.inspection.tables.find(
            (t) => t.id === (qTableId ?? storedPayload!.selectedTableId)
          ) ??
          storedPayload.inspection.tables.find(
            (t) => t.id === storedPayload!.inspection.recommendedTableId
          ) ??
          storedPayload.inspection.tables[0];
        if (rec) {
          setSelectedTableId(rec.id);
          void loadFullSinglePageTable(rec, storedPayload.inspection, effTabId, loaded);
        }
        return;
      }

      // Direct inspect if opened without cached payload
      setIsScanning(true);
      const tabRes = await getActiveTab();
      const tabId = parsedTabId ?? tabRes.data?.tabId;
      setTargetTabId(tabId);
      const res = await inspectActivePage({ tabId, maxPreviewRows: 30 });
      if (!mounted) return;
      if (res.ok && res.data) {
        setInspection(res.data);
        const rec =
          res.data.tables.find((t) => t.id === (qTableId ?? res.data!.recommendedTableId)) ??
          res.data.tables[0];
        if (rec) {
          setSelectedTableId(rec.id);
          void loadFullSinglePageTable(rec, res.data, tabId, loaded);
        }
      } else {
        setStatusError(res.error ?? 'Unable to inspect active webpage.');
      }
      setIsScanning(false);
    })();

    return () => {
      mounted = false;
    };
  }, [loadFullSinglePageTable]);

  // Update live if Popup triggers Auto Detect while Viewer is already open
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return;
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local' || !changes[VIEWER_STATE_KEY]?.newValue) return;
      const nextPayload = changes[VIEWER_STATE_KEY].newValue as ViewerPayload;
      if (!nextPayload.inspection) return;
      setTargetTabId(nextPayload.tabId);
      setInspection(nextPayload.inspection);
      setStatusError(null);
      const rec =
        nextPayload.inspection.tables.find((t) => t.id === nextPayload.selectedTableId) ??
        nextPayload.inspection.tables.find(
          (t) => t.id === nextPayload.inspection.recommendedTableId
        ) ??
        nextPayload.inspection.tables[0];
      if (rec) {
        setSelectedTableId(rec.id);
        void loadFullSinglePageTable(rec, nextPayload.inspection, nextPayload.tabId, settings);
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, [loadFullSinglePageTable, settings]);

  // Stream live extraction batches & table-scoped picker results into viewer table
  useChromeMessages(
    useCallback((msg) => {
      if (msg.type === 'NEXORA_PICKER_RESULT' && msg.payload.targetTableId?.startsWith('viewer:')) {
        const tableId = msg.payload.targetTableId.slice('viewer:'.length);
        const insp = inspectionRef.current;
        const tbl = insp?.tables.find((t) => t.id === tableId);
        if (insp && tbl) {
          const rawName = (msg.payload.suggestedName || msg.payload.tagName || 'Picked Field').trim();
          const baseKey =
            rawName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') ||
            'picked_field';
          const newField: FieldSchema = {
            id: `pick_${baseKey}_${Date.now().toString(36).slice(-4)}`,
            name: rawName,
            key: baseKey,
            selector: msg.payload.relativeSelector || msg.payload.selector,
            attribute: msg.payload.suggestedAttribute || 'text',
            ...(msg.payload.suggestedDataAttribute
              ? { dataAttribute: msg.payload.suggestedDataAttribute }
              : {}),
            dataType: msg.payload.suggestedDataType || 'text',
            sampleValues: msg.payload.sampleText ? [msg.payload.sampleText] : [],
            confidence: 0.94,
            nullable: true,
            enabled: true
          };
          void viewerAddFieldsRef.current?.(tbl, [newField]);
          void stopElementPicker(targetTabIdRef.current);
        }
        return;
      }

      const sid = activeSessionIdRef.current;
      if (!sid) return;
      if (msg.type === 'NEXORA_EXTRACTION_PROGRESS' && msg.payload.sessionId === sid) {
        setProgress(msg.payload);
      } else if (msg.type === 'NEXORA_EXTRACTION_BATCH' && msg.payload.sessionId === sid) {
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
      } else if (msg.type === 'NEXORA_EXTRACTION_COMPLETE' && msg.payload.sessionId === sid) {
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
      }
    }, [])
  );

  const selectedTable = useMemo(
    () => inspection?.tables.find((t) => t.id === selectedTableId) ?? inspection?.tables[0] ?? null,
    [inspection, selectedTableId]
  );

  const activeFields: FieldSchema[] = useMemo(() => {
    if (selectedTable) return selectedTable.fields;
    if (inspection && inspection.structuredData.length > 0) {
      return [
        {
          id: 'meta-fmt',
          name: 'Format',
          key: 'format',
          selector: '',
          attribute: 'text',
          dataType: 'text',
          sampleValues: [],
          confidence: 1,
          nullable: false,
          enabled: true
        },
        {
          id: 'meta-schema',
          name: 'Schema Type',
          key: 'schema',
          selector: '',
          attribute: 'text',
          dataType: 'text',
          sampleValues: [],
          confidence: 1,
          nullable: true,
          enabled: true
        },
        {
          id: 'meta-items',
          name: 'Items',
          key: 'items',
          selector: '',
          attribute: 'text',
          dataType: 'number',
          sampleValues: [],
          confidence: 1,
          nullable: false,
          enabled: true
        }
      ];
    }
    return [];
  }, [inspection, selectedTable]);

  const effectiveSourceRecords: ExtractedRecord[] = useMemo(() => {
    if (selectedTable && rawRecords.length > 0) return rawRecords;
    if (selectedTable) return previewRowsToRecords(selectedTable, inspection?.url ?? '');
    if (inspection && inspection.structuredData.length > 0) {
      return inspection.structuredData.map((b, idx) => ({
        id: `meta-row-${idx}`,
        rowIndex: idx,
        pageIndex: 0,
        sourceUrl: inspection.url,
        extractedAt: inspection.inspectedAt,
        values: {
          format: b.format.toUpperCase(),
          schema: b.schemaType ?? 'Metadata',
          items: String(b.itemCount)
        }
      }));
    }
    return [];
  }, [inspection, rawRecords, selectedTable]);

  const cleanedBundle = useMemo(() => {
    if (effectiveSourceRecords.length === 0) {
      return { records: [], quality: null };
    }
    return cleanRecordsLocal(effectiveSourceRecords, activeFields, DEFAULT_CLEAN_TOGGLES);
  }, [effectiveSourceRecords, activeFields]);

  const displayedBaseRecords = showCleaned ? cleanedBundle.records : effectiveSourceRecords;

  const visibleColumns = useMemo(
    () => activeFields.filter((f) => !hiddenCols.has(f.key)),
    [activeFields, hiddenCols]
  );

  const priceFieldKey = useMemo(
    () =>
      activeFields.find((f) => f.dataType === 'currency' || /price|cost|mrp|amount/i.test(f.name))
        ?.key ?? null,
    [activeFields]
  );

  const ratingFieldKey = useMemo(
    () =>
      activeFields.find((f) => f.dataType === 'rating' || /rating|stars/i.test(f.name))?.key ??
      null,
    [activeFields]
  );

  const urlColumns = useMemo(
    () =>
      activeFields.filter(
        (f) => f.dataType === 'url' || f.attribute === 'href' || /url|link/i.test(f.name)
      ),
    [activeFields]
  );

  const datasetInsights = useMemo(() => {
    const prices: number[] = [];
    const ratings: number[] = [];

    for (const rec of displayedBaseRecords) {
      if (priceFieldKey) {
        const rawP = String(rec.values[priceFieldKey] ?? '');
        const num = Number.parseFloat(rawP.replace(/[^0-9.]/g, ''));
        if (Number.isFinite(num) && num > 0) prices.push(num);
      }
      if (ratingFieldKey) {
        const rawR = String(rec.values[ratingFieldKey] ?? '');
        const num = Number.parseFloat(rawR.replace(/[^0-9.]/g, ''));
        if (Number.isFinite(num) && num > 0 && num <= 5) ratings.push(num);
      }
    }

    const priceStats =
      prices.length > 0
        ? {
            min: Math.min(...prices),
            max: Math.max(...prices),
            avg: Math.round(prices.reduce((a, b) => a + b, 0) / prices.length),
            count: prices.length
          }
        : null;

    const ratingStats =
      ratings.length > 0
        ? {
            avg: Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1)),
            count: ratings.length
          }
        : null;

    return { priceStats, ratingStats };
  }, [displayedBaseRecords, priceFieldKey, ratingFieldKey]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = displayedBaseRecords.filter((rec) => {
      if (q) {
        const matchesSearch = visibleColumns.some((col) =>
          String(rec.values[col.key] ?? '')
            .toLowerCase()
            .includes(q)
        );
        if (!matchesSearch) return false;
      }
      if (quickFilter === 'selected') {
        if (!selectedRowIds.has(rec.id)) return false;
      } else if (quickFilter === 'has-price' && priceFieldKey) {
        const rawP = String(rec.values[priceFieldKey] ?? '');
        const num = Number.parseFloat(rawP.replace(/[^0-9.]/g, ''));
        if (!Number.isFinite(num) || num <= 0) return false;
      } else if (quickFilter === 'top-rated' && ratingFieldKey) {
        const rawR = String(rec.values[ratingFieldKey] ?? '');
        const num = Number.parseFloat(rawR.replace(/[^0-9.]/g, ''));
        if (!Number.isFinite(num) || num < 4) return false;
      }
      return true;
    });

    if (!sortKey) return filtered;
    const copy = [...filtered];
    copy.sort((a, b) => {
      const av = String(a.values[sortKey] ?? '');
      const bv = String(b.values[sortKey] ?? '');
      const an = Number(av.replace(/[,$€£¥%]/g, ''));
      const bn = Number(bv.replace(/[,$€£¥%]/g, ''));
      if (av !== '' && bv !== '' && Number.isFinite(an) && Number.isFinite(bn)) {
        return sortDir === 'asc' ? an - bn : bn - an;
      }
      return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });
    return copy;
  }, [
    displayedBaseRecords,
    visibleColumns,
    searchQuery,
    quickFilter,
    selectedRowIds,
    priceFieldKey,
    ratingFieldKey,
    sortKey,
    sortDir
  ]);

  const effectiveLimit = pageSize === -1 ? Math.max(1, filteredAndSorted.length) : pageSize;
  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / effectiveLimit));
  const clampedPage = Math.min(pageIndex, totalPages - 1);
  const pageSlice = filteredAndSorted.slice(
    clampedPage * effectiveLimit,
    clampedPage * effectiveLimit + effectiveLimit
  );

  const getViewerCellValue = useCallback(
    (rec: ExtractedRecord, key: string) => rec.values[key],
    []
  );

  const {
    resizingCol,
    hasCustomWidths,
    getColumnWidth,
    getTotalTableWidth,
    startResize,
    autoFitColumn,
    autoFitAllColumns,
    resetColumnWidths,
    wasJustResized
  } = useResizableColumns({
    columns: visibleColumns,
    rows: filteredAndSorted,
    getCellValue: getViewerCellValue,
    indexColumnWidth: 52,
    minWidth: 56,
    maxWidth: 1200,
    initialMaxWidth: 280,
    resetToken: `${inspection?.url ?? ''}:${selectedTable?.id ?? ''}`
  });

  const handleDiscoverFields = useCallback(async () => {
    if (!selectedTable) return;
    setShowMoreDetailsPanel(true);
    setIsDiscoveringFields(true);
    setDiscoverError(null);
    const res = await discoverAdditionalTableFields({
      tabId: targetTabId,
      tableId: selectedTable.id,
      containerSelector: selectedTable.selector,
      rowSelector: selectedTable.rowSelector,
      existingFields: selectedTable.fields,
      includeHidden: false
    });
    setIsDiscoveringFields(false);
    if (res.ok && Array.isArray(res.data)) {
      setDiscoveredFields(res.data);
    } else {
      setDiscoverError(res.error || 'Could not scan extra row details from active tab.');
    }
  }, [selectedTable, targetTabId]);

  const handleAddFieldsToViewerTable = useCallback(
    async (table: DetectedTable, incomingFields: FieldSchema[]) => {
      const insp = inspectionRef.current;
      if (!insp || incomingFields.length === 0) return;

      const usedKeys = new Set(table.fields.map((f) => f.key));
      const usedNames = new Set(table.fields.map((f) => f.name.trim().toLowerCase()));
      const additions: FieldSchema[] = incomingFields.map((fld, idx) => {
        let key = fld.key || `field_${table.fields.length + idx + 1}`;
        let name = fld.name || `Field ${table.fields.length + idx + 1}`;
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

      const mergedFields = [...table.fields, ...additions];
      const updatedTable: DetectedTable = {
        ...table,
        fields: mergedFields,
        columnCount: mergedFields.length
      };
      const updatedInspection: PageInspectionResult = {
        ...insp,
        tables: insp.tables.map((t) => (t.id === table.id ? updatedTable : t))
      };

      const addedIds = new Set(incomingFields.map((f) => f.id));
      setDiscoveredFields((prev) => prev.filter((c) => !addedIds.has(c.id)));

      const extractRes = await extractTablePreviewRows({
        tabId: targetTabIdRef.current,
        containerSelector: updatedTable.selector,
        rowSelector: updatedTable.rowSelector,
        fields: additions,
        includeHidden: true,
        maxRows: Math.max(200, table.rowCount || 100)
      });

      const extractedNewRows =
        extractRes.ok && Array.isArray(extractRes.data) ? extractRes.data : [];

      const mergedPreviewRows = updatedTable.previewRows.map((prevRow, idx) => ({
        ...prevRow,
        ...(extractedNewRows[idx] ?? {})
      }));
      updatedTable.previewRows = mergedPreviewRows;
      updatedInspection.tables = updatedInspection.tables.map((t) =>
        t.id === table.id ? updatedTable : t
      );

      setInspection(updatedInspection);
      setRawRecords((prev) => {
        if (prev.length === 0) {
          return previewRowsToRecords(updatedTable, updatedInspection.url);
        }
        return prev.map((rec, idx) => ({
          ...rec,
          values: {
            ...rec.values,
            ...(extractedNewRows[idx] ?? {})
          },
          rawValues: {
            ...(rec.rawValues ?? {}),
            ...(extractedNewRows[idx] ?? {})
          }
        }));
      });
      showToast(`Added ${additions.length} column${additions.length === 1 ? '' : 's'}`);
    },
    [showToast]
  );

  const viewerAddFieldsRef = useRef<typeof handleAddFieldsToViewerTable | null>(null);
  viewerAddFieldsRef.current = handleAddFieldsToViewerTable;

  const handlePickFieldFromPage = useCallback(async () => {
    if (!selectedTable) return;
    await startElementPicker('field', targetTabId, selectedTable.selector, {
      rowSelector: selectedTable.rowSelector,
      targetTableId: `viewer:${selectedTable.id}`
    });
    showToast('Click any missing detail inside a row on the page');
  }, [selectedTable, targetTabId, showToast]);

  const handleSwitchTable = (table: DetectedTable) => {
    setSelectedTableId(table.id);
    setShowMoreDetailsPanel(false);
    setDiscoveredFields([]);
    if (inspection) {
      void loadFullSinglePageTable(table, inspection, targetTabId, settings);
    }
  };

  const handleReScan = async () => {
    setIsScanning(true);
    setStatusError(null);
    const res = await inspectActivePage({ tabId: targetTabId, maxPreviewRows: 30 });
    if (res.ok && res.data) {
      setInspection(res.data);
      const rec =
        res.data.tables.find((t) => t.id === res.data!.recommendedTableId) ?? res.data.tables[0];
      if (rec) {
        setSelectedTableId(rec.id);
        void loadFullSinglePageTable(rec, res.data, targetTabId, settings);
      }
      showToast(`Re-scanned ${res.data.domain}`);
    } else {
      setStatusError(res.error ?? 'Unable to re-scan source tab.');
    }
    setIsScanning(false);
  };

  const handleHighlightOnPage = async () => {
    if (!selectedTable || targetTabId === undefined) return;
    await highlightPageElement({
      tabId: targetTabId,
      selector: selectedTable.selector,
      rowSelector: selectedTable.rowSelector,
      fields: selectedTable.fields.map((f) =>
        hiddenCols.has(f.key) ? { ...f, enabled: false } : f
      ),
      label: selectedTable.label,
      scrollIntoView: true
    });
    showToast('Highlighted scraped fields on page');
  };

  const handleExtractAllPages = async () => {
    if (!selectedTable || !inspection || targetTabId === undefined) return;
    const sid = `viewer-multi-${Date.now()}`;
    setActiveSessionId(sid);
    setRawRecords([]);
    const baseCfg = buildConfigFromTable(selectedTable, inspection, settings, false);
    const hasPagination = Boolean(baseCfg.pagination && baseCfg.pagination.mode !== 'none');
    const allPagesCfg: ExtractionConfig = {
      ...baseCfg,
      maxRecords: undefined,
      timeoutMs: Math.max(settings.defaultTimeoutMs, 600_000),
      pagination: hasPagination
        ? {
            ...baseCfg.pagination,
            maxPages: Math.max(500, settings.defaultMaxPages, baseCfg.pagination.maxPages)
          }
        : {
            mode: 'infinite-scroll',
            maxPages: Math.max(500, settings.defaultMaxPages),
            delayMs: settings.defaultPageDelayMs,
            scrollStepPx: 700,
            stopOnDuplicateBatch: true
          }
    };
    setProgress({
      sessionId: sid,
      status: 'running',
      currentPage: 1,
      maxPages: allPagesCfg.pagination.maxPages,
      recordsExtracted: 0,
      uniqueRecords: 0,
      duplicatesSkipped: 0,
      elapsedMs: 0,
      currentAction: 'Extracting all pages...'
    });
    await startExtractionRun({ tabId: targetTabId, sessionId: sid, config: allPagesCfg });
  };

  const handleStopExtraction = async () => {
    if (!activeSessionId) return;
    await stopExtractionRun(activeSessionId, targetTabId);
    setProgress((p) =>
      p
        ? {
            ...p,
            status: 'cancelled',
            estimatedRemainingMs: undefined,
            currentAction: 'Stopped by user'
          }
        : p
    );
  };

  const handleStopNextPage = async () => {
    if (!activeSessionId) return;
    await stopNextPageExtraction(activeSessionId, targetTabId);
    showToast('Stopping next page extraction (preserving rows)');
  };

  const handleCopyFormat = async (fmt: 'csv' | 'json') => {
    if (filteredAndSorted.length === 0) return;
    let text = '';
    if (fmt === 'json') {
      const objs = filteredAndSorted.map((r) => {
        const o: Record<string, unknown> = {};
        for (const c of visibleColumns) o[c.key] = r.values[c.key] ?? '';
        return o;
      });
      text = JSON.stringify(objs, null, 2);
    } else {
      const escapeCsv = (v: string) =>
        /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
      const head = visibleColumns.map((c) => escapeCsv(c.name)).join(',');
      const body = filteredAndSorted.map((r) =>
        visibleColumns.map((c) => escapeCsv(String(r.values[c.key] ?? ''))).join(',')
      );
      text = [head, ...body].join('\n');
    }
    await navigator.clipboard.writeText(text);
    showToast(`Copied ${filteredAndSorted.length} rows as ${fmt.toUpperCase()}`);
  };

  const handleExportFormat = async (
    format: ExportFormat,
    recordsOverride?: ExtractedRecord[]
  ) => {
    const targetRecords = recordsOverride ?? filteredAndSorted;
    if (targetRecords.length === 0) return;
    const res = await triggerDownload(
      targetRecords,
      visibleColumns,
      {
        format,
        filename: `crawlora_${inspection?.domain || 'table'}_${new Date().toISOString().slice(0, 10)}.${format}`,
        selectedFields: visibleColumns.map((c) => c.key),
        includeHeaders: true,
        includeMetadata: true,
        delimiter: ','
      },
      {
        domain: inspection?.domain,
        includeSourceUrl: true,
        includeTimestamps: true
      }
    );
    if (res.success) {
      showToast(`Exported ${format.toUpperCase()} (${targetRecords.length} rows)`);
    } else {
      showToast(res.error ?? 'Export failed');
    }
  };

  const handleStartDeepEnrich = useCallback(
    async (opts: { urlFieldKey: string; selectedKeys: EnrichFieldKey[]; maxRows: number }) => {
      const insp = inspectionRef.current;
      const tbl = selectedTable;
      if (!insp || !tbl) return;

      const baseRows = rawRecords.length > 0 ? rawRecords : previewRowsToRecords(tbl, insp.url);
      if (rawRecords.length === 0 && baseRows.length > 0) {
        setRawRecords(baseRows);
      }

      const items = baseRows
        .slice(0, opts.maxRows)
        .map((rec) => ({
          recordId: rec.id,
          url: String(rec.values[opts.urlFieldKey] ?? '').trim()
        }))
        .filter((it) => /^https?:\/\//i.test(it.url));

      if (items.length === 0) {
        setEnrichErrorText('Selected link column does not contain valid HTTP(S) URLs.');
        return;
      }

      // Add selected enrichment columns onto the table schema right away
      const existingKeys = new Set(tbl.fields.map((f) => f.key));
      const newEnrichFields: FieldSchema[] = opts.selectedKeys
        .filter((k) => !existingKeys.has(k))
        .map((k) => {
          const def = DETAIL_ENRICH_FIELD_DEFS.find((d) => d.key === k)!;
          return {
            id: `enrich_${k}`,
            name: def.name,
            key: k,
            selector: '',
            attribute: 'text',
            dataType: def.dataType,
            sampleValues: [],
            confidence: 0.9,
            nullable: true,
            enabled: true
          };
        });

      if (newEnrichFields.length > 0) {
        const updatedTbl: DetectedTable = {
          ...tbl,
          fields: [...tbl.fields, ...newEnrichFields],
          columnCount: tbl.fields.length + newEnrichFields.length
        };
        setInspection({
          ...insp,
          tables: insp.tables.map((t) => (t.id === tbl.id ? updatedTbl : t))
        });
      }

      enrichAbortRef.current?.abort();
      const abortCtrl = new AbortController();
      enrichAbortRef.current = abortCtrl;
      setIsEnrichingLinks(true);
      setEnrichErrorText(null);
      setEnrichProgressText(`Starting deep enrich on ${items.length} links...`);

      const summary = await runDetailPageEnrichment({
        items,
        selectedKeys: opts.selectedKeys,
        delayMs: 320,
        signal: abortCtrl.signal,
        onRowEnriched: (recordId, enrichedValues) => {
          setRawRecords((prev) =>
            prev.map((rec) =>
              rec.id === recordId
                ? {
                    ...rec,
                    values: { ...rec.values, ...enrichedValues },
                    rawValues: { ...(rec.rawValues ?? {}), ...enrichedValues }
                  }
                : rec
            )
          );
        },
        onProgress: (_done, _total, status) => {
          setEnrichProgressText(status);
        }
      });

      setIsEnrichingLinks(false);
      if (summary.reason) {
        setEnrichErrorText(summary.reason);
      }
      setEnrichProgressText(
        `Finished: enriched ${summary.enriched} of ${summary.processed} page(s).`
      );
      showToast(`Enriched ${summary.enriched} rows from detail links`);
    },
    [rawRecords, selectedTable, showToast]
  );

  const handleStopDeepEnrich = useCallback(() => {
    enrichAbortRef.current?.abort();
    setIsEnrichingLinks(false);
  }, []);

  const handleRemoveSelectedRows = useCallback(() => {
    if (selectedRowIds.size === 0) return;
    setRawRecords((prev) => {
      const base =
        prev.length > 0
          ? prev
          : selectedTable && inspection
            ? previewRowsToRecords(selectedTable, inspection.url)
            : [];
      return base.filter((r) => !selectedRowIds.has(r.id));
    });
    showToast(`Removed ${selectedRowIds.size} row(s)`);
    setSelectedRowIds(new Set());
  }, [inspection, selectedRowIds, selectedTable, showToast]);

  const handleMinimizeWindow = () => {
    if (typeof chrome !== 'undefined' && chrome.windows?.getCurrent) {
      chrome.windows.getCurrent((win) => {
        if (win?.id !== undefined) {
          chrome.windows.update(win.id, { state: 'minimized' }).catch(() => {
            setIsBodyCollapsed((prev) => !prev);
          });
        } else {
          setIsBodyCollapsed((prev) => !prev);
        }
      });
    } else {
      setIsBodyCollapsed((prev) => !prev);
    }
  };

  const handleToggleMaximizeWindow = () => {
    if (typeof chrome !== 'undefined' && chrome.windows?.getCurrent) {
      chrome.windows.getCurrent((win) => {
        if (win?.id !== undefined) {
          const nextState = isMaximized ? 'normal' : 'maximized';
          setIsMaximized(!isMaximized);
          chrome.windows.update(win.id, { state: nextState }).catch(() => {});
        }
      });
    }
  };

  const handleCloseWindow = () => {
    window.close();
  };

  const handleToggleTheme = async () => {
    const next = effectiveTheme === 'dark' ? 'light' : 'dark';
    const updated = await saveSettings({ theme: next });
    setSettings(updated);
  };

  return (
    <HoverHelpProvider>
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--nx-bg-canvas)] text-slate-900 dark:text-slate-100">
      {/* Window Title & Controls Bar */}
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200/90 bg-gradient-to-r from-white via-indigo-50/45 to-sky-50/45 px-4 py-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:from-slate-950 dark:via-indigo-950/30 dark:to-slate-950">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandMark />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold tracking-tight">CRAWLORA Data Viewer</h1>
              {inspection?.domain && <Badge tone="indigo">{inspection.domain}</Badge>}
              {inspection?.category && <Badge tone="emerald">{inspection.category}</Badge>}
              {cleanedBundle.quality && (
                <Badge tone="neutral">
                  {Math.round(cleanedBundle.quality.overallCompleteness * 100)}% complete · {filteredAndSorted.length} rows
                </Badge>
              )}
            </div>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {inspection?.url || 'Inspecting active page...'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {toastMsg && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
              <Check className="h-3 w-3" />
              {toastMsg}
            </span>
          )}

          <button
            type="button"
            onClick={handleToggleTheme}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            title="Toggle Light / Dark theme"
          >
            {effectiveTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <Button
            variant="ghost"
            size="xs"
            onClick={() => setIsBodyCollapsed((p) => !p)}
            title="Collapse / Expand table view inside popup"
          >
            <span>{isBodyCollapsed ? 'Expand' : 'Collapse'}</span>
          </Button>

          <button
            type="button"
            onClick={handleMinimizeWindow}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            title="Minimize popup window"
            aria-label="Minimize window"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            <span>Minimize</span>
          </button>

          <button
            type="button"
            onClick={handleToggleMaximizeWindow}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            title={isMaximized ? 'Restore window size' : 'Maximize window'}
            aria-label="Maximize window"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleCloseWindow}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200 dark:hover:bg-rose-900/60"
            title="Close popup window"
            aria-label="Close window"
          >
            <X className="h-3.5 w-3.5" />
            <span>Close</span>
          </button>
        </div>
      </header>

      {!isBodyCollapsed && (
        <>
          {/* Detected Tables Tabs + Summary */}
          {inspection && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200/90 bg-slate-50/90 px-4 py-1.5 dark:border-slate-800 dark:bg-slate-900/75">
              <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto nx-scrollbar">
                {inspection.tables.slice(0, 4).map((t, idx) => {
                  const active = selectedTable?.id === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleSwitchTable(t)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                        active
                          ? 'border-indigo-500 bg-gradient-to-r from-indigo-600 to-blue-600 text-white shadow-sm'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="max-w-[200px] truncate">
                        {String(idx + 1).padStart(2, '0')}. {t.label}
                      </span>
                      <span
                        className={`rounded-md px-1.5 py-0.2 text-[10px] font-semibold tabular-nums ${
                          active
                            ? 'bg-white/20 text-white'
                            : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                        }`}
                      >
                        {t.rowCount}×{t.columnCount}
                      </span>
                    </button>
                  );
                })}
                {inspection.tables.length > 4 && (
                  <select
                    aria-label="All detected tables"
                    value={selectedTable?.id ?? ''}
                    onChange={(e) => {
                      const picked = inspection.tables.find((t) => t.id === e.target.value);
                      if (picked) handleSwitchTable(picked);
                    }}
                    className="max-w-[240px] shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    {inspection.tables.map((t, idx) => (
                      <option key={t.id} value={t.id}>
                        {String(idx + 1).padStart(2, '0')}. {t.label} ({t.rowCount}×{t.columnCount})
                      </option>
                    ))}
                  </select>
                )}
                {inspection.tables.length === 0 && inspection.structuredData.length > 0 && (
                  <Badge tone="cyan">
                    Structured Metadata ({inspection.structuredData.length} blocks)
                  </Badge>
                )}
              </div>

              {selectedTable && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Confidence: <strong>{getTableConfidenceLabel(selectedTable.confidence)}</strong> ·
                  Pagination: <strong>{inspection.detectedPagination?.mode ?? 'none'}</strong>
                </span>
              )}
            </div>
          )}

          {/* Added Functions Action Toolbar */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2 dark:border-slate-800 dark:bg-slate-950">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPageIndex(0);
                  }}
                  placeholder="Search detected rows..."
                  className="w-52 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900"
                />
              </div>

              <div className="relative">
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => setShowColumnMenu((p) => !p)}
                >
                  <Columns3 className="h-3.5 w-3.5" />
                  <span>
                    Columns ({visibleColumns.length}/{activeFields.length})
                  </span>
                </Button>
                {showColumnMenu && (
                  <div className="absolute left-0 top-full z-40 mt-1 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                    <div className="mb-1.5 flex items-center justify-between border-b border-slate-100 pb-1 text-[11px] font-semibold dark:border-slate-800">
                      <span>Toggle Columns</span>
                      <button
                        type="button"
                        onClick={() => setHiddenCols(new Set())}
                        className="text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        Show all
                      </button>
                    </div>
                    <div className="max-h-52 space-y-1 overflow-y-auto">
                      {activeFields.map((col) => (
                        <label
                          key={col.key}
                          className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <input
                            type="checkbox"
                            checked={!hiddenCols.has(col.key)}
                            onChange={(e) => {
                              setHiddenCols((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.delete(col.key);
                                else next.add(col.key);
                                return next;
                              });
                            }}
                          />
                          <span className="truncate">{col.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <Button
                variant={showMoreDetailsPanel ? 'primary' : 'outline'}
                size="xs"
                onClick={() => {
                  if (showMoreDetailsPanel) {
                    setShowMoreDetailsPanel(false);
                  } else {
                    void handleDiscoverFields();
                  }
                }}
                disabled={!selectedTable}
                title="Discover & add missing fields inside rows or pick from page"
                helpTitle="Add Missing Fields"
                helpText="Scans deeper inside rows for missed badges, discounts, and links, or lets you pick details on the page."
              >
                <Plus className="h-3.5 w-3.5" />
                <span>More Details</span>
              </Button>

              <Button
                variant={showEnrichPanel ? 'primary' : 'outline'}
                size="xs"
                onClick={() => {
                  setShowEnrichPanel((p) => !p);
                  if (!showEnrichPanel) setShowMoreDetailsPanel(false);
                }}
                disabled={!selectedTable}
                helpTitle="Deep Enrich From Links"
                helpText="Follows listing URLs automatically to pull full descriptions, brands, SKUs, stock, emails, and phones."
              >
                <Globe className="h-3.5 w-3.5" />
                <span>Enrich Links</span>
              </Button>

              <Button
                variant={showCleaned ? 'primary' : 'outline'}
                size="xs"
                onClick={() => setShowCleaned((p) => !p)}
                title="Switch between Cleaned & Raw values"
                helpTitle="Clean vs Original Data"
                helpText="Toggles automatic formatting (trimmed spaces, normalized prices, deduped rows) vs raw scraped text."
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{showCleaned ? 'Cleaned' : 'Original'}</span>
              </Button>

              <Button
                variant={wrapCells ? 'secondary' : 'outline'}
                size="xs"
                onClick={() => setWrapCells((p) => !p)}
                title="Wrap cell text to eliminate horizontal scrolling"
                helpTitle="Wrap Long Text"
                helpText="Wraps titles cleanly inside the column instead of cutting off, reducing horizontal scrolling."
              >
                <WrapText className="h-3.5 w-3.5" />
                <span>{wrapCells ? 'Wrap On' : 'Single Line'}</span>
              </Button>

              <Button
                variant={showThumbnails ? 'secondary' : 'outline'}
                size="xs"
                onClick={() => setShowThumbnails((p) => !p)}
                helpTitle="Image Thumbnails"
                helpText="Renders product/listing image previews directly inside image URL cells instead of plain text links."
              >
                <ImageIcon className="h-3.5 w-3.5" />
                <span>Thumbs</span>
              </Button>

              <Button
                variant={showInsightsBar ? 'secondary' : 'outline'}
                size="xs"
                onClick={() => setShowInsightsBar((p) => !p)}
                helpTitle="Toggle Quick Insights"
                helpText="Shows automatic Min/Avg/Max price metrics, average rating, and 1-click quick filters above the table."
              >
                <BarChart3 className="h-3.5 w-3.5" />
                <span>Insights</span>
              </Button>

              <Button
                variant="outline"
                size="xs"
                onClick={() => setCompactMode((p) => !p)}
                helpTitle="Row Spacing"
                helpText="Switch between Compact dense rows and Comfortable taller spacing."
              >
                <span>{compactMode ? 'Compact Rows' : 'Comfortable'}</span>
              </Button>

              <Button
                variant="outline"
                size="xs"
                onClick={autoFitAllColumns}
                disabled={visibleColumns.length === 0}
                title="Auto-fit all column widths to content"
                helpTitle="Auto-Fit Columns"
                helpText="Automatically sizes every column width to fit its headers and values cleanly."
              >
                <MoveHorizontal className="h-3.5 w-3.5" />
                <span>Auto-Fit</span>
              </Button>

              {hasCustomWidths && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={resetColumnWidths}
                  title="Reset column widths to default"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Widths</span>
                </Button>
              )}

              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPageIndex(0);
                }}
                aria-label="Rows per view"
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
              >
                <option value={50}>Show 50</option>
                <option value={100}>Show 100</option>
                <option value={250}>Show 250</option>
                <option value={-1}>Show All ({filteredAndSorted.length})</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant="outline"
                size="xs"
                onClick={() => void handleReScan()}
                loading={isScanning}
                helpTitle="Re-Scan Webpage"
                helpText="Re-inspects the source webpage to capture newly loaded or dynamically rendered items."
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
                <span>Re-Scan</span>
              </Button>

              <Button
                variant="outline"
                size="xs"
                onClick={() => void handleHighlightOnPage()}
                disabled={!selectedTable}
                helpTitle="Highlight on Webpage"
                helpText="Scrolls the browser tab to this table and outlines every extracted card or row."
              >
                <Highlighter className="h-3.5 w-3.5" />
                <span>Highlight</span>
              </Button>

              {progress?.status === 'running' ? (
                <>
                  <Button
                    variant="outline"
                    size="xs"
                    className="border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
                    onClick={() => void handleStopNextPage()}
                    title="Stop advancing to next pages and keep collected records"
                    helpTitle="Stop Next Page"
                    helpText="Stops advancing to further pages cleanly and keeps every row already collected."
                  >
                    <span>Stop Next Page</span>
                  </Button>
                  <Button
                    variant="danger"
                    size="xs"
                    onClick={() => void handleStopExtraction()}
                    helpTitle="Stop Extraction"
                    helpText="Stops immediately and preserves all collected rows in the table."
                  >
                    <Square className="h-3.5 w-3.5" />
                    <span>Stop ({rawRecords.length})</span>
                  </Button>
                </>
              ) : (
                <Button
                  variant="primary"
                  size="xs"
                  onClick={() => void handleExtractAllPages()}
                  disabled={!selectedTable}
                  helpTitle="Extract All Pages"
                  helpText="Automatically scrolls or clicks Next Page to gather all available pages into this table."
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Extract All Pages</span>
                </Button>
              )}

              <Button
                variant="outline"
                size="xs"
                onClick={() => void handleCopyFormat('csv')}
                helpTitle="Copy as CSV"
                helpText="Copies all filtered rows cleanly to your clipboard so you can paste directly into Excel or Sheets."
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Copy CSV</span>
              </Button>
              <Button
                variant="outline"
                size="xs"
                onClick={() => void handleCopyFormat('json')}
                helpTitle="Copy as JSON"
                helpText="Copies structured JSON objects for all visible rows to your clipboard."
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Copy JSON</span>
              </Button>
              <Button
                variant="emerald"
                size="xs"
                onClick={() => void handleExportFormat('xlsx')}
                helpTitle="Download Excel (.xlsx)"
                helpText="Downloads a formatted Excel workbook with auto-sized columns, frozen header row, and filters."
              >
                <Download className="h-3.5 w-3.5" />
                <span>XLSX</span>
              </Button>
              <Button
                variant="outline"
                size="xs"
                onClick={() => void handleExportFormat('csv')}
                helpTitle="Download CSV (.csv)"
                helpText="Downloads a UTF-8 spreadsheet file compatible with Excel, Google Sheets, and databases."
              >
                <Download className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>CSV</span>
              </Button>
            </div>
          </div>

          {statusError && (
            <div className="mx-4 mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              {statusError}
            </div>
          )}

          {showMoreDetailsPanel && selectedTable && (
            <div className="mx-4 mt-2 shrink-0">
              <TableFieldFinderPanel
                tableLabel={selectedTable.label}
                candidates={discoveredFields}
                isLoading={isDiscoveringFields}
                error={discoverError}
                onRescan={() => void handleDiscoverFields()}
                onAddFields={(newFields) => void handleAddFieldsToViewerTable(selectedTable, newFields)}
                onPickFromPage={() => void handlePickFieldFromPage()}
                onClose={() => setShowMoreDetailsPanel(false)}
              />
            </div>
          )}

          {showEnrichPanel && selectedTable && (
            <div className="mx-4 mt-2 shrink-0">
              <DetailEnrichPanel
                urlFields={urlColumns}
                totalRows={displayedBaseRecords.length}
                isEnriching={isEnrichingLinks}
                progressText={enrichProgressText}
                errorText={enrichErrorText}
                onStartEnrich={(opts) => void handleStartDeepEnrich(opts)}
                onStopEnrich={handleStopDeepEnrich}
                onClose={() => setShowEnrichPanel(false)}
              />
            </div>
          )}

          {/* Live Insights & Bulk Curation Strip */}
          {(showInsightsBar || selectedRowIds.size > 0) && displayedBaseRecords.length > 0 && (
            <div className="mx-4 mt-2 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white/95 px-3 py-1.5 text-[11px] shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900/95">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  {displayedBaseRecords.length} items
                </span>
                {datasetInsights.priceStats && (
                  <span className="rounded-md border border-emerald-200/80 bg-emerald-50/80 px-2 py-0.5 font-medium tabular-nums text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-200">
                    Price: {datasetInsights.priceStats.min.toLocaleString()}–
                    {datasetInsights.priceStats.max.toLocaleString()} · Avg{' '}
                    {datasetInsights.priceStats.avg.toLocaleString()}
                  </span>
                )}
                {datasetInsights.ratingStats && (
                  <span className="rounded-md border border-amber-200/80 bg-amber-50/80 px-2 py-0.5 font-medium tabular-nums text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-200">
                    ★ {datasetInsights.ratingStats.avg} avg ({datasetInsights.ratingStats.count} rated)
                  </span>
                )}

                <div className="flex items-center gap-1 border-l border-slate-200 pl-2 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => {
                      setQuickFilter('all');
                      setPageIndex(0);
                    }}
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      quickFilter === 'all'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    All
                  </button>
                  {priceFieldKey && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickFilter((p) => (p === 'has-price' ? 'all' : 'has-price'));
                        setPageIndex(0);
                      }}
                      className={`rounded-md px-2 py-0.5 font-medium transition ${
                        quickFilter === 'has-price'
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      Has Price
                    </button>
                  )}
                  {ratingFieldKey && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickFilter((p) => (p === 'top-rated' ? 'all' : 'top-rated'));
                        setPageIndex(0);
                      }}
                      className={`rounded-md px-2 py-0.5 font-medium transition ${
                        quickFilter === 'top-rated'
                          ? 'bg-amber-500 text-white'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      Rated 4+
                    </button>
                  )}
                </div>
              </div>

              {selectedRowIds.size > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-indigo-50/80 px-2 py-0.5 dark:bg-indigo-950/60">
                  <span className="font-semibold text-indigo-700 dark:text-indigo-200">
                    {selectedRowIds.size} selected
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleExportFormat(
                        'xlsx',
                        filteredAndSorted.filter((r) => selectedRowIds.has(r.id))
                      )
                    }
                    className="rounded bg-emerald-600 px-2 py-0.5 font-semibold text-white hover:bg-emerald-700"
                  >
                    Export XLSX
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleExportFormat(
                        'csv',
                        filteredAndSorted.filter((r) => selectedRowIds.has(r.id))
                      )
                    }
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    Export CSV
                  </button>
                  <button
                    type="button"
                    onClick={handleRemoveSelectedRows}
                    className="inline-flex items-center gap-1 rounded bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-700"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Remove</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedRowIds(new Set())}
                    className="px-1 text-slate-500 hover:underline dark:text-slate-400"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Full-Height Spacious Colorized Data Grid Canvas */}
          <div className="flex-1 overflow-auto p-3 nx-scrollbar">
            {pageSlice.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                {isScanning
                  ? 'Scanning active webpage...'
                  : 'No rows match the current table or search filter.'}
              </div>
            ) : (
              <div className="w-fit min-w-full overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_2px_10px_rgba(15,23,42,0.05)] dark:border-slate-800 dark:bg-slate-900">
                <table
                  style={{
                    tableLayout: 'fixed',
                    width: `${
                      getTotalTableWidth(
                        visibleColumns.map((c) => c.key),
                        true
                      ) + 34
                    }px`
                  }}
                  className="border-collapse text-left text-xs"
                >
                  <colgroup>
                    <col style={{ width: '34px' }} />
                    <col style={{ width: `${getColumnWidth('__index__')}px` }} />
                    {visibleColumns.map((col) => (
                      <col key={col.key} style={{ width: `${getColumnWidth(col.key)}px` }} />
                    ))}
                  </colgroup>
                  <thead className="sticky top-0 z-20 shadow-[0_1px_2px_rgba(15,23,42,0.06)]">
                    <tr>
                      <th
                        style={{ width: '34px' }}
                        className={`select-none border-b border-r border-slate-200/90 px-2 py-2.5 text-center dark:border-slate-700/80 ${INDEX_HEADER_CLASS}`}
                      >
                        <input
                          type="checkbox"
                          aria-label="Select all visible rows"
                          checked={
                            pageSlice.length > 0 &&
                            pageSlice.every((r) => selectedRowIds.has(r.id))
                          }
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setSelectedRowIds((prev) => {
                              const next = new Set(prev);
                              for (const r of pageSlice) {
                                if (checked) next.add(r.id);
                                else next.delete(r.id);
                              }
                              return next;
                            });
                          }}
                        />
                      </th>
                      <th
                        style={{ width: `${getColumnWidth('__index__')}px` }}
                        className={`relative select-none border-b border-r border-slate-200/90 px-2.5 py-2.5 text-center text-[11px] font-bold dark:border-slate-700/80 ${INDEX_HEADER_CLASS}`}
                      >
                        #
                        <ColumnResizeHandle
                          colKey="__index__"
                          colName="Row Number"
                          isActive={resizingCol?.key === '__index__'}
                          currentWidth={resizingCol?.width}
                          onStartResize={startResize}
                          onAutoFit={autoFitColumn}
                        />
                      </th>
                      {visibleColumns.map((col, colIdx) => {
                        const isSorted = sortKey === col.key;
                        const theme = getColumnTheme(col.name, colIdx, col.dataType);
                        return (
                          <th
                            key={col.key}
                            style={{ width: `${getColumnWidth(col.key)}px` }}
                            onClick={() => {
                              if (wasJustResized()) return;
                              if (sortKey === col.key) {
                                setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                              } else {
                                setSortKey(col.key);
                                setSortDir('asc');
                              }
                            }}
                            title={`${col.name} (${theme.shortTag}) — click to sort, drag right edge to resize`}
                            className={`relative cursor-pointer select-none border-b border-r border-slate-200/90 px-3 py-2.5 font-semibold last:border-r-0 dark:border-slate-700/80 ${theme.headerClass} ${theme.headerHoverClass}`}
                          >
                            <span className="flex items-center justify-between gap-1 pr-1">
                              <span className="flex min-w-0 items-center gap-1.5">
                                <span className={`h-2 w-2 shrink-0 rounded-full ${theme.dotClass}`} />
                                <span className="truncate">{col.name}</span>
                              </span>
                              <ArrowDownUp
                                className={`h-3 w-3 shrink-0 ${
                                  isSorted ? 'text-indigo-600 dark:text-indigo-300' : 'opacity-45'
                                }`}
                              />
                            </span>
                            <ColumnResizeHandle
                              colKey={col.key}
                              colName={col.name}
                              isActive={resizingCol?.key === col.key}
                              currentWidth={resizingCol?.width}
                              onStartResize={startResize}
                              onAutoFit={autoFitColumn}
                            />
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {pageSlice.map((rec, idx) => {
                      const rowNum = clampedPage * effectiveLimit + idx + 1;
                      const padClass = compactMode ? 'px-3 py-1.5' : 'px-3 py-2';
                      return (
                        <tr key={rec.id} className={TABLE_ROW_STRIPE_CLASS}>
                          <td className={`${padClass} ${INDEX_CELL_CLASS}`}>
                            <input
                              type="checkbox"
                              aria-label={`Select row ${rowNum}`}
                              checked={selectedRowIds.has(rec.id)}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setSelectedRowIds((prev) => {
                                  const next = new Set(prev);
                                  if (checked) next.add(rec.id);
                                  else next.delete(rec.id);
                                  return next;
                                });
                              }}
                            />
                          </td>
                          <td className={`${padClass} ${INDEX_CELL_CLASS}`}>
                            <span className={getRowIndexBadgeClass(rowNum)}>{rowNum}</span>
                          </td>
                          {visibleColumns.map((col, colIdx) => {
                            const val = String(rec.values[col.key] ?? '');
                            const theme = getColumnTheme(col.name, colIdx, col.dataType);
                            const isUrl =
                              /^https?:\/\//i.test(val) ||
                              theme.kind === 'url' ||
                              theme.kind === 'image';
                            const shouldWrap = wrapCells && !isUrl;
                            return (
                              <td
                                key={col.key}
                                title={val}
                                className={`${padClass} border-r border-slate-200/70 text-slate-700 last:border-r-0 dark:border-slate-800/70 dark:text-slate-200 ${theme.cellTintClass} ${
                                  shouldWrap
                                    ? 'whitespace-normal break-words align-top leading-snug'
                                    : 'truncate whitespace-nowrap align-middle'
                                }`}
                              >
                                <ColorizedTableCell
                                  value={val}
                                  theme={theme}
                                  wrap={shouldWrap}
                                  compact={compactMode}
                                  showImageThumb={showThumbnails}
                                />
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Bottom Status / Pagination Bar */}
          <footer className="flex shrink-0 items-center justify-between border-t border-slate-200 bg-white px-4 py-2 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
            <span>
              Showing {pageSlice.length === 0 ? 0 : clampedPage * effectiveLimit + 1}–
              {clampedPage * effectiveLimit + pageSlice.length} of {filteredAndSorted.length} rows
              {progress?.status === 'running' ? ` · ${progress.currentAction}` : ''}
            </span>
            {totalPages > 1 && (
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="xs"
                  disabled={clampedPage === 0}
                  onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
                >
                  Prev
                </Button>
                <span className="tabular-nums">
                  Page {clampedPage + 1} / {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="xs"
                  disabled={clampedPage >= totalPages - 1}
                  onClick={() => setPageIndex((p) => Math.min(totalPages - 1, p + 1))}
                >
                  Next
                </Button>
              </div>
            )}
          </footer>
        </>
      )}
    </div>
    </HoverHelpProvider>
  );
};
