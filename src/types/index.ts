/**
 * Nexora — Core TypeScript Contracts Across All 10 Architecture Layers.
 *
 * All core extraction, cleaning, workflow execution, quality analysis, and
 * export operations run 100% locally inside the browser without external APIs.
 */

// ---------------------------------------------------------------------------
// Layer 1: Page & DOM Inspection
// ---------------------------------------------------------------------------

export type TableSourceKind =
  | 'html-table'
  | 'headerless-table'
  | 'css-grid'
  | 'flexbox'
  | 'aria-table'
  | 'aria-grid'
  | 'card-list'
  | 'repeating-list'
  | 'structured-data';

export type ContainerRegion =
  | 'main'
  | 'sidebar'
  | 'header'
  | 'footer'
  | 'modal'
  | 'scrollable'
  | 'unknown';

export type FieldDataType =
  | 'text'
  | 'number'
  | 'currency'
  | 'date'
  | 'url'
  | 'image'
  | 'email'
  | 'phone'
  | 'rating'
  | 'boolean'
  | 'html';

export type FieldExtractAttribute =
  | 'text'
  | 'innerText'
  | 'href'
  | 'src'
  | 'alt'
  | 'title'
  | 'value'
  | 'data'
  | 'outerHTML';

export interface FieldSchema {
  id: string;
  name: string;
  key: string;
  selector: string;
  attribute: FieldExtractAttribute;
  dataAttribute?: string;
  dataType: FieldDataType;
  sampleValues: string[];
  /** Confidence score from 0 to 1. */
  confidence: number;
  nullable: boolean;
  enabled: boolean;
  columnIndex?: number;
  cleaningRules?: CleaningRuleConfig[];
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DetectedTable {
  id: string;
  label: string;
  sourceKind: TableSourceKind;
  region: ContainerRegion;
  selector: string;
  rowSelector: string;
  headerSelector?: string;
  rowCount: number;
  columnCount: number;
  hasHeaders: boolean;
  hasColspanOrRowspan: boolean;
  isScrollable: boolean;
  scrollContainerSelector?: string;
  /** Confidence score from 0 to 100 for Main vs Sidebar ranking. */
  confidence: number;
  boundingBox?: BoundingBox;
  fields: FieldSchema[];
  previewRows: Record<string, string>[];
  paginationHint?: PaginationStrategy;
}

export interface StructuredDataBlock {
  format: 'json-ld' | 'microdata' | 'open-graph' | 'meta';
  schemaType?: string;
  itemCount: number;
  rawData: Record<string, unknown> | Record<string, unknown>[];
}

export interface PageInspectionDiagnostics {
  totalDomNodes: number;
  inspectionTimeMs: number;
  warnings: string[];
}

export interface PageInspectionResult {
  url: string;
  title: string;
  domain: string;
  inspectedAt: number;
  tables: DetectedTable[];
  recommendedTableId: string | null;
  structuredData: StructuredDataBlock[];
  detectedPagination: PaginationStrategy | null;
  hasDynamicContent: boolean;
  frameCount: number;
  category?: string;
  layoutType?: string;
  explanationBullets?: string[];
  fieldCandidates?: string[];
  isPartialInspection?: boolean;
  diagnostics?: PageInspectionDiagnostics;
}

// ---------------------------------------------------------------------------
// Layer 2: Visual Selector & Schema Builder
// ---------------------------------------------------------------------------

export type SelectorPickMode =
  | 'container'
  | 'row'
  | 'field'
  | 'next-button'
  | 'load-more'
  | 'expand-button';

export interface SelectorPickResult {
  mode: SelectorPickMode;
  selector: string;
  relativeSelector?: string;
  matchedCount: number;
  sampleText: string;
  tagName: string;
  attributes: Record<string, string>;
  targetTableId?: string;
  suggestedName?: string;
  suggestedAttribute?: FieldExtractAttribute;
  suggestedDataAttribute?: string;
  suggestedDataType?: FieldDataType;
}

export interface DiscoveredFieldCandidate {
  id: string;
  field: FieldSchema;
  sourceHint: string;
  matchCount: number;
  sampleRowCount: number;
}

// ---------------------------------------------------------------------------
// Layer 3: Pagination & Scroll Orchestration
// ---------------------------------------------------------------------------

export type PaginationMode =
  | 'none'
  | 'next-button'
  | 'numbered-links'
  | 'load-more'
  | 'infinite-scroll'
  | 'inner-scroll'
  | 'url-pattern';

export interface PaginationStrategy {
  mode: PaginationMode;
  selector?: string;
  scrollContainerSelector?: string;
  urlPattern?: string;
  startPage?: number;
  maxPages: number;
  delayMs: number;
  scrollStepPx?: number;
  waitForSelector?: string;
  stopOnDuplicateBatch: boolean;
  confidence?: number;
}

// ---------------------------------------------------------------------------
// Layer 4: Core Extraction Engine
// ---------------------------------------------------------------------------

export type ExtractionStatus =
  | 'idle'
  | 'inspecting'
  | 'running'
  | 'paused'
  | 'completed'
  | 'cancelled'
  | 'error';

export interface ExtractionConfig {
  id: string;
  name: string;
  targetUrl?: string;
  containerSelector: string;
  rowSelector: string;
  fields: FieldSchema[];
  pagination: PaginationStrategy;
  expandSelector?: string;
  includeHiddenColumns?: boolean;
  deduplicateRows: boolean;
  deduplicateByFields?: string[];
  maxRecords?: number;
  waitAfterActionMs: number;
  timeoutMs: number;
  cleaningRules: CleaningRuleConfig[];
  workflowId?: string;
}

export type ExtractedCellValue = string | number | boolean | null;

export interface ExtractedRecord {
  id: string;
  rowIndex: number;
  pageIndex: number;
  sourceUrl: string;
  extractedAt: number;
  values: Record<string, ExtractedCellValue>;
  rawValues?: Record<string, string>;
  isDuplicate?: boolean;
  warnings?: string[];
}

export interface ExtractionProgress {
  sessionId: string;
  status: ExtractionStatus;
  currentPage: number;
  maxPages: number;
  recordsExtracted: number;
  uniqueRecords: number;
  duplicatesSkipped: number;
  elapsedMs: number;
  estimatedRemainingMs?: number;
  currentAction: string;
  error?: string;
}

// ---------------------------------------------------------------------------
// Layer 5: Local Data Cleaning & Quality Analysis
// ---------------------------------------------------------------------------

export type CleaningRuleType =
  | 'trim-whitespace'
  | 'collapse-spaces'
  | 'strip-html'
  | 'normalize-currency'
  | 'parse-number'
  | 'normalize-date'
  | 'normalize-phone'
  | 'extract-email'
  | 'extract-rating'
  | 'extract-url'
  | 'regex-replace'
  | 'case-transform'
  | 'default-value'
  | 'remove-empty-rows'
  | 'deduplicate';

export interface CleaningRuleParams {
  pattern?: string;
  replacement?: string;
  flags?: string;
  caseMode?: 'upper' | 'lower' | 'title';
  currencySymbol?: string;
  dateFormat?: 'iso' | 'us' | 'eu';
  defaultValue?: string;
  stripSymbols?: boolean;
}

export interface CleaningRuleConfig {
  id: string;
  type: CleaningRuleType;
  enabled: boolean;
  targetFields: string[] | '*';
  params?: CleaningRuleParams;
}

export interface FieldQualityMetrics {
  fieldKey: string;
  fieldName: string;
  totalCount: number;
  nonEmptyCount: number;
  emptyCount: number;
  uniqueCount: number;
  /** Ratio from 0 to 1. */
  completeness: number;
  inferredType: FieldDataType;
  sampleIssues: string[];
}

export interface DataQualitySummary {
  totalRows: number;
  validRows: number;
  emptyRowsRemoved: number;
  duplicateRowsCount: number;
  /** Ratio from 0 to 1. */
  overallCompleteness: number;
  /** Composite quality score from 0 to 100. */
  qualityScore: number;
  fieldMetrics: FieldQualityMetrics[];
  warnings: string[];
  evaluatedAt: number;
}

// ---------------------------------------------------------------------------
// Layer 6: Workflow & Recipe Automation (20 Built-In + Custom)
// ---------------------------------------------------------------------------

export type WorkflowCategory =
  | 'ecommerce'
  | 'directory'
  | 'jobs'
  | 'realestate'
  | 'tables'
  | 'structured-data'
  | 'leads'
  | 'media'
  | 'content'
  | 'custom';

export type BuiltInWorkflowId =
  | 'wf-ecommerce-catalog'
  | 'wf-product-reviews'
  | 'wf-price-comparison'
  | 'wf-business-directory'
  | 'wf-restaurant-listings'
  | 'wf-job-board-feed'
  | 'wf-real-estate-listings'
  | 'wf-html-data-table'
  | 'wf-multi-page-list'
  | 'wf-infinite-scroll-feed'
  | 'wf-jsonld-structured'
  | 'wf-contact-leads'
  | 'wf-news-articles'
  | 'wf-forum-threads'
  | 'wf-financial-table'
  | 'wf-academic-citations'
  | 'wf-event-calendar'
  | 'wf-image-gallery'
  | 'wf-faq-accordion'
  | 'wf-social-profiles';

export type WorkflowStepAction =
  | 'inspect'
  | 'expand'
  | 'extract'
  | 'paginate'
  | 'clean'
  | 'deduplicate'
  | 'export';

export interface WorkflowStep {
  id: string;
  action: WorkflowStepAction;
  description: string;
  params?: Record<string, unknown>;
}

export interface WorkflowDefinition {
  id: BuiltInWorkflowId | (string & {});
  name: string;
  description: string;
  category: WorkflowCategory;
  isBuiltIn: boolean;
  version: string;
  urlPatterns: string[];
  icon?: string;
  tags: string[];
  config: Omit<ExtractionConfig, 'id' | 'name'>;
  steps: WorkflowStep[];
  defaultExportFormat: ExportFormat;
  createdAt: number;
  updatedAt: number;
}

// ---------------------------------------------------------------------------
// Layer 7: Session & Storage Persistence
// ---------------------------------------------------------------------------

export interface ExtractionSession {
  id: string;
  title: string;
  url: string;
  domain: string;
  status: ExtractionStatus;
  config: ExtractionConfig;
  records: ExtractedRecord[];
  qualitySummary: DataQualitySummary | null;
  progress: ExtractionProgress;
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
  tags?: string[];
}

export interface SessionSummary {
  id: string;
  title: string;
  url: string;
  domain: string;
  status: ExtractionStatus;
  recordCount: number;
  qualityScore: number | null;
  createdAt: number;
  updatedAt: number;
}

// ---------------------------------------------------------------------------
// Layer 8: Multi-Format Export Engine
// ---------------------------------------------------------------------------

export type ExportFormat =
  | 'csv'
  | 'txt'
  | 'json'
  | 'xlsx'
  | 'tsv'
  | 'html'
  | 'xml'
  | 'md';

export interface ExportOptions {
  format: ExportFormat;
  filename: string;
  includeHeaders: boolean;
  selectedFields?: string[];
  delimiter?: string;
  jsonPretty?: boolean;
  xlsxSheetName?: string;
  xlsxAutoFilter?: boolean;
  xlsxFreezeHeader?: boolean;
  htmlTitle?: string;
  xmlRootElement?: string;
  xmlRowElement?: string;
  includeMetadata?: boolean;
  bomForUtf8?: boolean;
}

export interface ExportResult {
  success: boolean;
  format: ExportFormat;
  filename: string;
  rowCount: number;
  byteSize: number;
  mimeType: string;
  error?: string;
}

// ---------------------------------------------------------------------------
// Layer 9: Extension Settings & Preferences
// ---------------------------------------------------------------------------

export type ThemeMode = 'system' | 'light' | 'dark';

export interface AppSettings {
  theme: ThemeMode;
  defaultExportFormat: ExportFormat;
  defaultMaxPages: number;
  defaultPageDelayMs: number;
  autoDetectOnOpen: boolean;
  highlightDetectedTables: boolean;
  autoCleanWhitespace: boolean;
  autoDeduplicate: boolean;
  maxStoredSessions: number;
  maxPreviewRows: number;
  includeUtf8BomInCsv: boolean;
  confirmBeforeClear: boolean;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'system',
  defaultExportFormat: 'csv',
  defaultMaxPages: 10,
  defaultPageDelayMs: 600,
  autoDetectOnOpen: true,
  highlightDetectedTables: true,
  autoCleanWhitespace: true,
  autoDeduplicate: true,
  maxStoredSessions: 25,
  maxPreviewRows: 250,
  includeUtf8BomInCsv: true,
  confirmBeforeClear: true
};

// ---------------------------------------------------------------------------
// Layer 10: Chrome Runtime Messaging (NEXORA_*)
// ---------------------------------------------------------------------------

export interface ActiveTabInfo {
  tabId: number;
  url: string;
  title: string;
  domain: string;
  isRestricted?: boolean;
}

export type NexoraMessage =
  | {
      type: 'NEXORA_PING';
    }
  | {
      type: 'NEXORA_GET_ACTIVE_TAB';
    }
  | {
      type: 'NEXORA_OPEN_SIDEPANEL';
      payload?: { tabId?: number };
    }
  | {
      type: 'NEXORA_INSPECT_PAGE';
      payload?: {
        tabId?: number;
        includeHidden?: boolean;
        maxPreviewRows?: number;
      };
    }
  | {
      type: 'NEXORA_INSPECT_RESULT';
      payload: PageInspectionResult;
    }
  | {
      type: 'NEXORA_HIGHLIGHT_ELEMENT';
      payload: {
        tabId?: number;
        selector: string;
        rowSelector?: string;
        fields?: Array<Pick<FieldSchema, 'name' | 'key' | 'selector' | 'attribute' | 'dataType' | 'enabled'>>;
        label?: string;
        color?: string;
        scrollIntoView?: boolean;
      };
    }
  | {
      type: 'NEXORA_CLEAR_HIGHLIGHTS';
      payload?: { tabId?: number };
    }
  | {
      type: 'NEXORA_START_PICKER';
      payload: {
        tabId?: number;
        mode: SelectorPickMode;
        containerSelector?: string;
        rowSelector?: string;
        targetTableId?: string;
      };
    }
  | {
      type: 'NEXORA_DISCOVER_TABLE_FIELDS';
      payload: {
        tabId?: number;
        tableId?: string;
        containerSelector?: string;
        rowSelector: string;
        existingFields: FieldSchema[];
        includeHidden?: boolean;
      };
    }
  | {
      type: 'NEXORA_EXTRACT_TABLE_FIELDS';
      payload: {
        tabId?: number;
        containerSelector?: string;
        rowSelector: string;
        fields: FieldSchema[];
        includeHidden?: boolean;
        maxRows?: number;
      };
    }
  | {
      type: 'NEXORA_STOP_PICKER';
      payload?: { tabId?: number };
    }
  | {
      type: 'NEXORA_PICKER_RESULT';
      payload: SelectorPickResult;
    }
  | {
      type: 'NEXORA_START_EXTRACTION';
      payload: {
        tabId?: number;
        sessionId: string;
        config: ExtractionConfig;
      };
    }
  | {
      type: 'NEXORA_PAUSE_EXTRACTION';
      payload: { tabId?: number; sessionId: string };
    }
  | {
      type: 'NEXORA_RESUME_EXTRACTION';
      payload: { tabId?: number; sessionId: string };
    }
  | {
      type: 'NEXORA_STOP_EXTRACTION';
      payload: { tabId?: number; sessionId: string };
    }
  | {
      type: 'NEXORA_STOP_NEXT_PAGE';
      payload: { tabId?: number; sessionId: string };
    }
  | {
      type: 'NEXORA_EXTRACTION_PROGRESS';
      payload: ExtractionProgress;
    }
  | {
      type: 'NEXORA_EXTRACTION_BATCH';
      payload: {
        sessionId: string;
        pageIndex: number;
        records: ExtractedRecord[];
      };
    }
  | {
      type: 'NEXORA_EXTRACTION_COMPLETE';
      payload: {
        sessionId: string;
        progress: ExtractionProgress;
        records: ExtractedRecord[];
        qualitySummary?: DataQualitySummary;
      };
    }
  | {
      type: 'NEXORA_EXTRACTION_ERROR';
      payload: {
        sessionId: string;
        error: string;
      };
    }
  | {
      type: 'NEXORA_GET_SESSION';
      payload: { sessionId: string };
    }
  | {
      type: 'NEXORA_LIST_SESSIONS';
    }
  | {
      type: 'NEXORA_SAVE_SESSION';
      payload: { session: ExtractionSession };
    }
  | {
      type: 'NEXORA_DELETE_SESSION';
      payload: { sessionId: string };
    }
  | {
      type: 'NEXORA_EXPORT_DATA';
      payload: {
        sessionId?: string;
        records: ExtractedRecord[];
        fields: FieldSchema[];
        options: ExportOptions;
      };
    }
  | {
      type: 'NEXORA_OPEN_VIEWER';
      payload?: {
        tabId?: number;
        tableId?: string;
        inspection?: PageInspectionResult;
      };
    }
  | {
      type: 'NEXORA_GET_SETTINGS';
    }
  | {
      type: 'NEXORA_UPDATE_SETTINGS';
      payload: Partial<AppSettings>;
    };

export type NexoraMessageType = NexoraMessage['type'];

export interface NexoraResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}
