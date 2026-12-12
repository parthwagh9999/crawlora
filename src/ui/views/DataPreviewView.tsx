import React, { useCallback, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  MoveHorizontal,
  RotateCcw,
  Search,
  Sparkles,
  Table as TableIcon
} from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { Card } from '@/ui/components/Card';
import { ColorizedTableCell } from '@/ui/components/ColorizedTableCell';
import { ColumnResizeHandle } from '@/ui/components/ColumnResizeHandle';
import { EmptyState } from '@/ui/components/EmptyState';
import { useResizableColumns } from '@/ui/hooks/useResizableColumns';
import {
  getColumnTheme,
  getRowIndexBadgeClass,
  INDEX_CELL_CLASS,
  INDEX_HEADER_CLASS,
  TABLE_ROW_STRIPE_CLASS
} from '@/ui/utils/table-theme';
import type { DataQualitySummary, ExtractedRecord, FieldSchema } from '@/types';
import type { CleaningToggleState } from '@/ui/types/navigation';

export interface DataPreviewViewProps {
  rawRecords: ExtractedRecord[];
  cleanedRecords: ExtractedRecord[];
  fields: FieldSchema[];
  qualitySummary: DataQualitySummary | null;
  cleaningToggles: CleaningToggleState;
  onUpdateCleaningToggles: (next: CleaningToggleState) => void;
  onGoToExports: () => void;
}

const PAGE_SIZE = 50;

export const DataPreviewView: React.FC<DataPreviewViewProps> = ({
  rawRecords,
  cleanedRecords,
  fields,
  qualitySummary,
  cleaningToggles,
  onUpdateCleaningToggles,
  onGoToExports
}) => {
  const [showCleaned, setShowCleaned] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const activeFields = useMemo(() => fields.filter((f) => f.enabled), [fields]);
  const dataset = showCleaned ? cleanedRecords : rawRecords;

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return dataset;
    return dataset.filter((rec) =>
      Object.values(rec.values).some((val) =>
        String(val ?? '')
          .toLowerCase()
          .includes(q)
      )
    );
  }, [dataset, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageSlice = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRecords.slice(start, start + PAGE_SIZE);
  }, [filteredRecords, safePage]);

  const missingCellCount = useMemo(() => {
    if (!qualitySummary) return 0;
    return qualitySummary.fieldMetrics.reduce((sum, m) => sum + m.emptyCount, 0);
  }, [qualitySummary]);

  const getCellValue = useCallback((rec: ExtractedRecord, key: string) => rec.values[key], []);

  const {
    resizingCol,
    hasCustomWidths,
    getColumnWidth,
    getTotalTableWidth,
    startResize,
    autoFitColumn,
    autoFitAllColumns,
    resetColumnWidths
  } = useResizableColumns({
    columns: activeFields,
    rows: filteredRecords,
    getCellValue,
    indexColumnWidth: 44,
    minWidth: 56,
    maxWidth: 960,
    initialMaxWidth: 220
  });

  if (rawRecords.length === 0) {
    return (
      <EmptyState
        icon={<TableIcon className="h-5 w-5" />}
        title="No extracted dataset loaded"
        description="Extract a table, run a workflow, or load a saved session from History to inspect, clean, and verify data quality."
      />
    );
  }

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Data Preview &amp; Quality
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Showing {filteredRecords.length.toLocaleString()} records ({showCleaned ? 'Cleaned' : 'Original'})
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setShowCleaned(false)}
              className={`rounded-md px-2 py-1 font-medium ${
                !showCleaned
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Original
            </button>
            <button
              type="button"
              onClick={() => setShowCleaned(true)}
              className={`rounded-md px-2 py-1 font-medium ${
                showCleaned
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Cleaned
            </button>
          </div>
          <Button variant="primary" size="xs" onClick={onGoToExports}>
            <Download className="h-3.5 w-3.5" />
            <span>Export</span>
          </Button>
        </div>
      </div>

      {/* Data Quality Summary */}
      {qualitySummary && (
        <Card
          title="Data Quality Summary"
          actions={
            <Badge
              tone={
                qualitySummary.qualityScore >= 85
                  ? 'emerald'
                  : qualitySummary.qualityScore >= 60
                    ? 'amber'
                    : 'rose'
              }
            >
              Score: {qualitySummary.qualityScore}/100
            </Badge>
          }
        >
          <div className="grid grid-cols-5 gap-1.5 text-center">
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 p-2 dark:border-indigo-900/50 dark:bg-indigo-950/35">
              <p className="text-[10px] font-medium text-indigo-600 dark:text-indigo-300">Total</p>
              <p className="text-xs font-bold tabular-nums text-indigo-950 dark:text-indigo-100">{qualitySummary.totalRows}</p>
            </div>
            <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 p-2 dark:border-emerald-900/50 dark:bg-emerald-950/35">
              <p className="text-[10px] font-medium text-emerald-600 dark:text-emerald-300">Valid</p>
              <p className="text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                {qualitySummary.validRows}
              </p>
            </div>
            <div className="rounded-xl border border-amber-100 bg-amber-50/70 p-2 dark:border-amber-900/50 dark:bg-amber-950/35">
              <p className="text-[10px] font-medium text-amber-600 dark:text-amber-300">Dupes</p>
              <p className="text-xs font-bold tabular-nums text-amber-700 dark:text-amber-300">
                {qualitySummary.duplicateRowsCount}
              </p>
            </div>
            <div className="rounded-xl border border-rose-100 bg-rose-50/70 p-2 dark:border-rose-900/50 dark:bg-rose-950/35">
              <p className="text-[10px] font-medium text-rose-600 dark:text-rose-300">Missing</p>
              <p className="text-xs font-bold tabular-nums text-rose-700 dark:text-rose-300">{missingCellCount}</p>
            </div>
            <div className="rounded-xl border border-sky-100 bg-sky-50/70 p-2 dark:border-sky-900/50 dark:bg-sky-950/35">
              <p className="text-[10px] font-medium text-sky-600 dark:text-sky-300">Complete</p>
              <p className="text-xs font-bold tabular-nums text-sky-800 dark:text-sky-200">
                {Math.round(qualitySummary.overallCompleteness * 100)}%
              </p>
            </div>
          </div>
        </Card>
      )}

      {/* Interactive Data Cleaning Controls */}
      <Card
        title={
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
            <span>Local Data Cleaning</span>
          </span>
        }
      >
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['deduplicate', 'Deduplicate'],
              ['trimWhitespace', 'Whitespace'],
              ['normalizeCurrency', 'Currency'],
              ['normalizeDates', 'Dates'],
              ['extractUrls', 'URLs'],
              ['normalizePhones', 'Phones'],
              ['removeEmptyRows', 'Empty Rows']
            ] as const
          ).map(([key, label]) => {
            const active = cleaningToggles[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() =>
                  onUpdateCleaningToggles({
                    ...cleaningToggles,
                    [key]: !active
                  })
                }
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                  active
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200'
                    : 'border-slate-200 bg-white text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400'
                }`}
              >
                {active ? '✓ ' : ''}
                {label}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Search + Windowed Paginated Data Grid */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Filter rows across all columns..."
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <Button
            variant="outline"
            size="xs"
            onClick={autoFitAllColumns}
            title="Auto-fit columns to content"
          >
            <MoveHorizontal className="h-3.5 w-3.5" />
            <span>Auto-Fit</span>
          </Button>
          {hasCustomWidths && (
            <Button variant="ghost" size="xs" onClick={resetColumnWidths} title="Reset widths">
              <RotateCcw className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>

        <div className="max-h-[360px] overflow-auto rounded-2xl border border-slate-200/90 bg-white shadow-sm nx-scrollbar dark:border-slate-800 dark:bg-slate-900">
          <table
            style={{
              tableLayout: 'fixed',
              width: `${getTotalTableWidth(
                activeFields.map((f) => f.key),
                true
              )}px`
            }}
            className="border-collapse text-left text-[11px]"
          >
            <colgroup>
              <col style={{ width: `${getColumnWidth('__index__')}px` }} />
              {activeFields.map((f) => (
                <col key={f.id} style={{ width: `${getColumnWidth(f.key)}px` }} />
              ))}
            </colgroup>
            <thead className="sticky top-0 z-10 shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
              <tr>
                <th
                  style={{ width: `${getColumnWidth('__index__')}px` }}
                  className={`relative select-none border-b border-r border-slate-200/90 px-2.5 py-2 text-center font-mono text-[10px] font-bold dark:border-slate-800 ${INDEX_HEADER_CLASS}`}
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
                {activeFields.map((f, colIdx) => {
                  const theme = getColumnTheme(f.name, colIdx, f.dataType);
                  return (
                    <th
                      key={f.id}
                      style={{ width: `${getColumnWidth(f.key)}px` }}
                      className={`relative select-none whitespace-nowrap border-b border-r border-slate-200/90 px-2.5 py-2 font-semibold last:border-r-0 dark:border-slate-800 ${theme.headerClass}`}
                      title={f.name}
                    >
                      <span className="flex items-center gap-1.5 pr-1">
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${theme.dotClass}`} />
                        <span className="truncate">{f.name}</span>
                      </span>
                      <ColumnResizeHandle
                        colKey={f.key}
                        colName={f.name}
                        isActive={resizingCol?.key === f.key}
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
                const rowNum = (safePage - 1) * PAGE_SIZE + idx + 1;
                return (
                  <tr key={rec.id || idx} className={TABLE_ROW_STRIPE_CLASS}>
                    <td className={`px-2 py-1.5 ${INDEX_CELL_CLASS}`}>
                      <span className={getRowIndexBadgeClass(rowNum)}>{rowNum}</span>
                    </td>
                    {activeFields.map((f, colIdx) => {
                      const val = rec.values[f.key];
                      const str = val === null || val === undefined ? '' : String(val);
                      const theme = getColumnTheme(f.name, colIdx, f.dataType);
                      return (
                        <td
                          key={f.id}
                          className={`truncate whitespace-nowrap border-r border-slate-200/70 px-2.5 py-1.5 text-slate-700 last:border-r-0 dark:border-slate-800/60 dark:text-slate-300 ${theme.cellTintClass}`}
                          title={str}
                        >
                          <ColorizedTableCell value={str} theme={theme} compact />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span className="tabular-nums">
            Page {safePage} of {totalPages} ({filteredRecords.length} rows)
          </span>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="xs"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="outline"
              size="xs"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
