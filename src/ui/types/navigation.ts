import type {
  ActiveTabInfo,
  AppSettings,
  CleaningRuleConfig,
  DataQualitySummary,
  DetectedTable,
  ExportFormat,
  ExportOptions,
  ExtractedRecord,
  ExtractionConfig,
  ExtractionProgress,
  ExtractionSession,
  FieldSchema,
  PageInspectionResult,
  PaginationStrategy,
  SelectorPickMode,
  SelectorPickResult,
  SessionSummary,
  WorkflowDefinition
} from '@/types';

export type SidePanelViewId =
  | 'overview'
  | 'find-data'
  | 'tables'
  | 'elements'
  | 'workflows'
  | 'extraction'
  | 'preview'
  | 'history'
  | 'exports'
  | 'settings';

export interface NavItem {
  id: SidePanelViewId;
  label: string;
  shortLabel: string;
  description: string;
}

export const SIDEPANEL_NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', shortLabel: 'Overview', description: 'Page recognition & quick actions' },
  { id: 'find-data', label: 'Find Data', shortLabel: 'Find Data', description: 'Structured & unstructured discovery' },
  { id: 'tables', label: 'Tables', shortLabel: 'Tables', description: 'Detected tables & columns' },
  { id: 'elements', label: 'Elements', shortLabel: 'Elements', description: 'Interactive webpage picker' },
  { id: 'workflows', label: 'Workflows', shortLabel: 'Workflows', description: '20 presets & custom recipes' },
  { id: 'extraction', label: 'Extraction', shortLabel: 'Extract', description: 'Configure & run extraction' },
  { id: 'preview', label: 'Data Preview', shortLabel: 'Preview', description: 'Inspect, clean & verify quality' },
  { id: 'history', label: 'History', shortLabel: 'History', description: 'Saved & resumable sessions' },
  { id: 'exports', label: 'Exports', shortLabel: 'Exports', description: '8-format local export' },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', description: 'Theme, limits & permissions' }
];

export interface ExtendedSettings extends AppSettings {
  filenamePattern: string;
  defaultMaxRecords: number;
  defaultTimeoutMs: number;
  defaultPaginationMode: PaginationStrategy['mode'];
  advancedMode: boolean;
}

export const DEFAULT_EXTENDED_SETTINGS: ExtendedSettings = {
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
  confirmBeforeClear: true,
  filenamePattern: 'crawlora_{domain}_{date}',
  defaultMaxRecords: 1000,
  defaultTimeoutMs: 30000,
  defaultPaginationMode: 'next-button',
  advancedMode: false
};

export interface WorkspaceState {
  activeTab: ActiveTabInfo | null;
  inspection: PageInspectionResult | null;
  isInspecting: boolean;
  inspectionError: string | null;
  selectedTableId: string | null;
  pickerActive: boolean;
  pickerMode: SelectorPickMode;
  pickerResult: SelectorPickResult | null;
  config: ExtractionConfig;
  activeSessionId: string | null;
  progress: ExtractionProgress | null;
  rawRecords: ExtractedRecord[];
  cleanedRecords: ExtractedRecord[];
  qualitySummary: DataQualitySummary | null;
  sessions: SessionSummary[];
  workflows: WorkflowDefinition[];
  settings: ExtendedSettings;
}

export interface StorageStats {
  sessionCount: number;
  workflowCount: number;
  estimatedBytes: number;
  quotaBytes: number;
}

export interface ExportScopeOption {
  scope: 'all' | 'selected' | 'table' | 'all-tables-workbook' | 'all-tables-sheets';
  tableId?: string;
  selectedRecordIds?: string[];
  includeSourceUrl: boolean;
  includeTimestamps: boolean;
}

export interface PageEntityItem {
  id: string;
  kind: 'json-ld' | 'schema' | 'open-graph' | 'microdata' | 'rdfa' | 'embedded-json' | 'links' | 'images' | 'prices' | 'emails' | 'phones' | 'dates';
  label: string;
  description: string;
  count: number;
  sampleValues: string[];
  fields: FieldSchema[];
  rows: Record<string, string>[];
}

export interface CleaningToggleState {
  deduplicate: boolean;
  trimWhitespace: boolean;
  normalizeCurrency: boolean;
  normalizeDates: boolean;
  extractUrls: boolean;
  normalizePhones: boolean;
  removeEmptyRows: boolean;
}

export type {
  ActiveTabInfo,
  CleaningRuleConfig,
  DataQualitySummary,
  DetectedTable,
  ExportFormat,
  ExportOptions,
  ExtractedRecord,
  ExtractionConfig,
  ExtractionProgress,
  ExtractionSession,
  FieldSchema,
  PageInspectionResult,
  PaginationStrategy,
  SelectorPickMode,
  SelectorPickResult,
  SessionSummary,
  WorkflowDefinition
};
