import React, { useState } from 'react';
import {
  CheckSquare,
  Crosshair,
  Download,
  ExternalLink,
  Eye,
  Highlighter,
  Layers,
  Play,
  Sparkles,
  Square,
  Table2
} from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { Card } from '@/ui/components/Card';
import { EmptyState } from '@/ui/components/EmptyState';
import { ResizableSimpleTable } from '@/ui/components/ResizableSimpleTable';
import { TableFieldFinderPanel } from '@/ui/components/TableFieldFinderPanel';
import type {
  DetectedTable,
  DiscoveredFieldCandidate,
  FieldSchema,
  PageInspectionResult
} from '@/types';
import { getRegionLabel, getTableConfidenceLabel } from '@/ui/utils/page-analysis';

export interface TablesViewProps {
  inspection: PageInspectionResult | null;
  selectedTableId: string | null;
  includeHidden: boolean;
  isInspecting: boolean;
  discoveredByTable?: Record<string, DiscoveredFieldCandidate[]>;
  discoveringTableId?: string | null;
  discoverErrorByTable?: Record<string, string | null>;
  pickingForTableId?: string | null;
  loadingPreviewTableId?: string | null;
  onToggleIncludeHidden: (next: boolean) => void;
  onFindTables: () => void;
  onSelectTable?: (table: DetectedTable) => void;
  onHighlightTable: (table: DetectedTable) => void;
  onToggleFieldEnabled: (tableId: string, fieldId: string) => void;
  onExtractTable: (table: DetectedTable) => void;
  onExtractAllTables: () => void;
  onQuickExportTable: (table: DetectedTable) => void;
  onPopOutTable?: (table: DetectedTable) => void;
  onDiscoverMoreFields?: (table: DetectedTable) => void;
  onPickFieldForTable?: (table: DetectedTable) => void;
  onAddFieldsToTable?: (table: DetectedTable, fields: FieldSchema[]) => void;
  onLoadMorePreviewRows?: (table: DetectedTable, requestedCount: number) => void;
}

export const TablesView: React.FC<TablesViewProps> = ({
  inspection,
  selectedTableId,
  includeHidden,
  isInspecting,
  discoveredByTable = {},
  discoveringTableId = null,
  discoverErrorByTable = {},
  pickingForTableId = null,
  loadingPreviewTableId = null,
  onToggleIncludeHidden,
  onFindTables,
  onSelectTable,
  onHighlightTable,
  onToggleFieldEnabled,
  onExtractTable,
  onExtractAllTables,
  onQuickExportTable,
  onPopOutTable,
  onDiscoverMoreFields,
  onPickFieldForTable,
  onAddFieldsToTable,
  onLoadMorePreviewRows
}) => {
  const [expandedPreviewId, setExpandedPreviewId] = useState<string | null>(null);
  const [finderOpenTableId, setFinderOpenTableId] = useState<string | null>(null);
  const [previewLimitByTable, setPreviewLimitByTable] = useState<Record<string, number>>({});
  const tables = inspection?.tables ?? [];

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Detected Tables &amp; Grids
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            HTML tables, ARIA grids, CSS Grid/Flexbox tables, and repeating card lists
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            size="xs"
            onClick={onFindTables}
            loading={isInspecting}
            helpTitle="Highlight Tables on Page"
            helpText="Scans the webpage and outlines all detected tables & product cards with clickable numbered badges."
          >
            <Highlighter className="h-3.5 w-3.5" />
            <span>FIND TABLES</span>
          </Button>
          {tables.length > 1 && (
            <Button
              variant="secondary"
              size="xs"
              onClick={onExtractAllTables}
              helpTitle="Extract All Tables"
              helpText="Combines preview rows from every detected table on this page into a single dataset ready to export."
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Extract All Tables</span>
            </Button>
          )}
        </div>
      </div>

      <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div>
          <span className="font-medium text-slate-800 dark:text-slate-200">
            Include Hidden / Expandable Content
          </span>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Include hidden table columns and collapsed accordion/detail rows during scan &amp; extraction
          </p>
        </div>
        <input
          type="checkbox"
          checked={includeHidden}
          onChange={(e) => onToggleIncludeHidden(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
        />
      </label>

      {tables.length === 0 ? (
        <EmptyState
          icon={<Table2 className="h-5 w-5" />}
          title="No tables detected yet"
          description="Click FIND TABLES to scan the active page and highlight all HTML tables, ARIA grids, and repeating card groups directly on the webpage."
          action={
            <Button variant="primary" onClick={onFindTables} loading={isInspecting}>
              <Highlighter className="h-3.5 w-3.5" />
              <span>FIND TABLES</span>
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {tables.map((table, idx) => {
            const code = `TABLE ${String(idx + 1).padStart(2, '0')}`;
            const confLabel = getTableConfidenceLabel(table.confidence);
            const regionLabel = getRegionLabel(table.region);
            const isExpanded = expandedPreviewId === table.id;
            const isRecommended = inspection?.recommendedTableId === table.id;
            const isSelected = selectedTableId === table.id;

            return (
              <Card
                key={table.id}
                className={isSelected ? 'ring-2 ring-indigo-500/40' : ''}
                bodyClassName="p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectTable?.(table)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectTable?.(table);
                      }
                    }}
                    title="Select this table and highlight its exact scraped field boxes on the webpage"
                    className="min-w-0 flex-1 cursor-pointer rounded-lg p-0.5 transition hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
                        {code}
                      </span>
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        · {table.rowCount} rows × {table.columnCount} cols
                      </span>
                      <Badge
                        tone={
                          confLabel === 'High'
                            ? 'emerald'
                            : confLabel === 'Medium'
                              ? 'amber'
                              : 'neutral'
                        }
                      >
                        Confidence: {confLabel}
                      </Badge>
                      <Badge tone="neutral">Source: {regionLabel}</Badge>
                      {isRecommended && <Badge tone="indigo">Recommended</Badge>}
                      {isSelected && <Badge tone="emerald">Selected</Badge>}
                    </div>
                    <p className="mt-1 truncate text-xs text-slate-600 dark:text-slate-300">
                      {table.label} ({table.sourceKind})
                    </p>
                  </div>

                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => onHighlightTable(table)}
                    helpTitle="Locate & Highlight Table"
                    helpText="Scrolls the webpage to this table and draws tight multi-colored boxes around every scraped field."
                  >
                    <Highlighter className="h-3.5 w-3.5" />
                    <span>Locate</span>
                  </Button>
                </div>

                {/* Column Checkboxes + Find More Details */}
                <div className="mt-2.5 border-t border-slate-100 pt-2 dark:border-slate-800">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Columns ({table.fields.filter((f) => f.enabled).length}/{table.fields.length} enabled)
                    </p>
                    <div className="flex flex-wrap items-center gap-1">
                      {onDiscoverMoreFields && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextOpen = finderOpenTableId === table.id ? null : table.id;
                            setFinderOpenTableId(nextOpen);
                            if (nextOpen) {
                              onDiscoverMoreFields(table);
                            }
                          }}
                          data-help="Scans deeper inside every card or row for missed badges, shipping info, discounts, and links to add."
                          data-help-title="Find More Details"
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                            finderOpenTableId === table.id
                              ? 'border-indigo-500 bg-indigo-600 text-white'
                              : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                          }`}
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>Find More Details</span>
                        </button>
                      )}
                      {onPickFieldForTable && (
                        <button
                          type="button"
                          onClick={() => onPickFieldForTable(table)}
                          data-help="Click any missing price, badge, or label directly on the webpage to add it as a new column here."
                          data-help-title="Select Missing Detail"
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                            pickingForTableId === table.id
                              ? 'border-sky-500 bg-sky-600 text-white'
                              : 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                          }`}
                        >
                          <Crosshair className="h-3 w-3" />
                          <span>
                            {pickingForTableId === table.id ? 'Picking...' : '+ Select from Page'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {table.fields.map((field) => (
                      <button
                        key={field.id}
                        type="button"
                        onClick={() => onToggleFieldEnabled(table.id, field.id)}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                          field.enabled
                            ? 'border-indigo-200 bg-indigo-50/70 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200'
                            : 'border-slate-200 bg-slate-50 text-slate-400 line-through dark:border-slate-800 dark:bg-slate-950 dark:text-slate-500'
                        }`}
                      >
                        {field.enabled ? (
                          <CheckSquare className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
                        ) : (
                          <Square className="h-3 w-3" />
                        )}
                        <span>{field.name}</span>
                      </button>
                    ))}
                  </div>
                  {pickingForTableId === table.id && (
                    <p className="mt-2 flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-medium text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/50 dark:text-sky-200">
                      <Crosshair className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        Element Picker active — click any missing detail inside a row on the page to add it as a new column here.
                      </span>
                    </p>
                  )}
                </div>

                {/* Discover Extra Details & Add Custom Fields Drawer */}
                {finderOpenTableId === table.id && onAddFieldsToTable && (
                  <TableFieldFinderPanel
                    tableLabel={code}
                    candidates={discoveredByTable[table.id] ?? []}
                    isLoading={discoveringTableId === table.id}
                    error={discoverErrorByTable[table.id] ?? null}
                    onRescan={() => onDiscoverMoreFields?.(table)}
                    onAddFields={(newFields) => {
                      onAddFieldsToTable(table, newFields);
                      setExpandedPreviewId(table.id);
                    }}
                    onPickFromPage={
                      onPickFieldForTable ? () => onPickFieldForTable(table) : undefined
                    }
                    onClose={() => setFinderOpenTableId(null)}
                  />
                )}

                {/* Action Row */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        if (!isExpanded) onSelectTable?.(table);
                        setExpandedPreviewId(isExpanded ? null : table.id);
                      }}
                      helpTitle="Preview & Resize Table"
                      helpText="Opens an interactive table preview where you can adjust column widths, row heights, and row count."
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>{isExpanded ? 'Hide Preview' : 'Preview Table'}</span>
                    </Button>
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => onQuickExportTable(table)}
                      disabled={table.previewRows.length === 0}
                      helpTitle="Quick Export Table"
                      helpText="Takes the currently detected rows directly to the 8-format export screen (Excel, CSV, JSON, etc.)."
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Quick Export</span>
                    </Button>
                    {onPopOutTable && (
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => onPopOutTable(table)}
                        helpTitle="Pop Out Large Table"
                        helpText="Opens this table inside a full-screen window with analytics, deep link enrichment, and bulk actions."
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Pop Out</span>
                      </Button>
                    )}
                  </div>

                  <Button
                    variant="primary"
                    size="xs"
                    onClick={() => onExtractTable(table)}
                    helpTitle="Extract This Table"
                    helpText="Collects all matching rows across this page (and next pages if enabled) using your selected columns."
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Extract This Table</span>
                  </Button>
                </div>

                {/* Inline Resizable & Row-Adjustable Preview Table */}
                {isExpanded && (
                  <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
                    {(() => {
                      const currentLimit = previewLimitByTable[table.id] ?? 6;
                      const visibleRows =
                        currentLimit === -1
                          ? table.previewRows
                          : table.previewRows.slice(0, currentLimit);
                      return (
                        <ResizableSimpleTable
                          fields={table.fields.filter((f) => f.enabled)}
                          rows={visibleRows}
                          showIndexColumn
                          showControls
                          totalRowCount={Math.max(table.rowCount, table.previewRows.length)}
                          rowLimit={currentLimit}
                          isLoadingRows={loadingPreviewTableId === table.id}
                          onChangeRowLimit={(nextLimit) => {
                            setPreviewLimitByTable((prev) => ({ ...prev, [table.id]: nextLimit }));
                            const targetNeed =
                              nextLimit === -1
                                ? Math.max(table.rowCount, 100)
                                : nextLimit;
                            if (
                              onLoadMorePreviewRows &&
                              targetNeed > table.previewRows.length &&
                              table.previewRows.length < Math.max(table.rowCount, targetNeed)
                            ) {
                              onLoadMorePreviewRows(table, nextLimit);
                            }
                          }}
                          resetToken={table.id}
                          emptyText="No preview rows captured for this table."
                        />
                      );
                    })()}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
