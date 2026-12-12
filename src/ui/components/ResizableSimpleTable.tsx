import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MoveHorizontal, RotateCcw, WrapText } from 'lucide-react';
import { useResizableColumns } from '@/ui/hooks/useResizableColumns';
import { ColumnResizeHandle } from '@/ui/components/ColumnResizeHandle';
import { ColorizedTableCell } from '@/ui/components/ColorizedTableCell';
import { Button } from '@/ui/components/Button';
import {
  getColumnTheme,
  getRowIndexBadgeClass,
  INDEX_CELL_CLASS,
  INDEX_HEADER_CLASS,
  TABLE_ROW_STRIPE_CLASS
} from '@/ui/utils/table-theme';

export interface SimpleTableField {
  id: string;
  key: string;
  name: string;
  dataType?: string;
}

export interface ResizableSimpleTableProps {
  fields: SimpleTableField[];
  rows: Record<string, unknown>[];
  showIndexColumn?: boolean;
  resetToken?: string | number | null;
  emptyText?: string;
  showControls?: boolean;
  totalRowCount?: number;
  rowLimit?: number;
  onChangeRowLimit?: (nextLimit: number) => void;
  isLoadingRows?: boolean;
  initialContainerHeight?: number;
}

export const ResizableSimpleTable: React.FC<ResizableSimpleTableProps> = ({
  fields,
  rows,
  showIndexColumn = false,
  resetToken = null,
  emptyText = 'No rows available.',
  showControls = false,
  totalRowCount,
  rowLimit,
  onChangeRowLimit,
  isLoadingRows = false,
  initialContainerHeight = 260
}) => {
  const [wrapCells, setWrapCells] = useState(false);
  const [rowHeightPx, setRowHeightPx] = useState<number | null>(null);
  const [containerHeightPx, setContainerHeightPx] = useState<number>(initialContainerHeight);
  const [resizingRowIndex, setResizingRowIndex] = useState<number | null>(null);

  const rowDragRef = useRef<{ startY: number; startHeight: number; rIdx: number } | null>(null);
  const boxDragRef = useRef<{ startY: number; startHeight: number } | null>(null);

  useEffect(() => {
    setRowHeightPx(null);
    setWrapCells(false);
    setContainerHeightPx(initialContainerHeight);
  }, [resetToken, initialContainerHeight]);

  const getCellValue = useCallback(
    (row: Record<string, unknown>, key: string) => row[key],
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
    resetColumnWidths
  } = useResizableColumns({
    columns: fields,
    rows,
    getCellValue,
    indexColumnWidth: 44,
    minWidth: 56,
    maxWidth: 900,
    initialMaxWidth: 220,
    resetToken
  });

  const handleStartRowResize = useCallback(
    (rIdx: number, e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const tr = (e.currentTarget.closest('tr') as HTMLTableRowElement | null);
      const startHeight =
        rowHeightPx ?? (tr ? Math.round(tr.getBoundingClientRect().height) : 32);

      rowDragRef.current = { startY: e.clientY, startHeight, rIdx };
      setResizingRowIndex(rIdx);
      document.body.style.cursor = 'row-resize';
      document.body.style.userSelect = 'none';

      const onMouseMove = (moveEvt: MouseEvent) => {
        if (!rowDragRef.current) return;
        const delta = moveEvt.clientY - rowDragRef.current.startY;
        const nextHeight = Math.max(24, Math.min(180, Math.round(rowDragRef.current.startHeight + delta)));
        setRowHeightPx(nextHeight);
        if (nextHeight >= 40) {
          setWrapCells(true);
        }
      };

      const onMouseUp = () => {
        rowDragRef.current = null;
        setResizingRowIndex(null);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    },
    [rowHeightPx]
  );

  const handleStartContainerResize = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      boxDragRef.current = { startY: e.clientY, startHeight: containerHeightPx };
      document.body.style.cursor = 'ns-resize';
      document.body.style.userSelect = 'none';

      const onMouseMove = (moveEvt: MouseEvent) => {
        if (!boxDragRef.current) return;
        const delta = moveEvt.clientY - boxDragRef.current.startY;
        const nextHeight = Math.max(140, Math.min(720, Math.round(boxDragRef.current.startHeight + delta)));
        setContainerHeightPx(nextHeight);
      };

      const onMouseUp = () => {
        boxDragRef.current = null;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    },
    [containerHeightPx]
  );

  const handleResetAllSizes = () => {
    resetColumnWidths();
    setRowHeightPx(null);
    setWrapCells(false);
    setContainerHeightPx(initialContainerHeight);
  };

  if (rows.length === 0) {
    return <p className="p-3 text-xs text-slate-500">{emptyText}</p>;
  }

  const totalWidth = getTotalTableWidth(
    fields.map((f) => f.key),
    showIndexColumn
  );

  const hasCustomSize =
    hasCustomWidths ||
    rowHeightPx !== null ||
    wrapCells ||
    containerHeightPx !== initialContainerHeight;

  const totalAvailable = totalRowCount ?? rows.length;

  return (
    <div className="flex flex-col">
      {showControls && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200/90 bg-slate-50/90 px-2.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900/90">
          <div className="flex flex-wrap items-center gap-1.5">
            {onChangeRowLimit && (
              <select
                aria-label="Preview rows count"
                value={rowLimit ?? 6}
                onChange={(e) => onChangeRowLimit(Number(e.target.value))}
                className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value={6}>6 rows</option>
                <option value={15}>15 rows</option>
                <option value={30}>30 rows</option>
                <option value={-1}>All ({totalAvailable} rows)</option>
              </select>
            )}

            <button
              type="button"
              onClick={() => {
                setWrapCells((p) => !p);
                if (!wrapCells && rowHeightPx === null) {
                  setRowHeightPx(48);
                }
              }}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                wrapCells
                  ? 'border-indigo-400 bg-indigo-600 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
              }`}
              title="Toggle multi-line cell wrapping"
            >
              <WrapText className="h-3 w-3" />
              <span>{wrapCells ? 'Wrap On' : 'Wrap'}</span>
            </button>

            <select
              aria-label="Row height preset"
              value={
                rowHeightPx === null
                  ? 'auto'
                  : rowHeightPx <= 30
                    ? '28'
                    : rowHeightPx <= 48
                      ? '44'
                      : rowHeightPx >= 64
                        ? '68'
                        : 'custom'
              }
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'auto') {
                  setRowHeightPx(null);
                } else {
                  const px = Number(v);
                  setRowHeightPx(px);
                  if (px >= 44) setWrapCells(true);
                }
              }}
              className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              title="Change row height or drag any row edge"
            >
              <option value="auto">Row: Auto</option>
              <option value="28">Row: Compact (28px)</option>
              <option value="44">Row: Medium (44px)</option>
              <option value="68">Row: Tall (68px)</option>
              {rowHeightPx !== null &&
                ![28, 44, 68].includes(rowHeightPx) && (
                  <option value="custom">Row: {rowHeightPx}px</option>
                )}
            </select>
          </div>

          <div className="flex items-center gap-1">
            {isLoadingRows && (
              <span className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                Loading rows...
              </span>
            )}
            <Button
              variant="outline"
              size="xs"
              onClick={autoFitAllColumns}
              title="Auto-fit all column widths"
            >
              <MoveHorizontal className="h-3 w-3" />
              <span>Auto-Fit</span>
            </Button>
            {hasCustomSize && (
              <Button
                variant="ghost"
                size="xs"
                onClick={handleResetAllSizes}
                title="Reset column widths & row sizes"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </Button>
            )}
          </div>
        </div>
      )}

      <div
        style={showControls ? { maxHeight: `${containerHeightPx}px` } : undefined}
        className="overflow-auto nx-scrollbar"
      >
        <table
          style={{ tableLayout: 'fixed', width: `${totalWidth}px` }}
          className="border-collapse text-left text-[11px]"
        >
          <colgroup>
            {showIndexColumn && <col style={{ width: `${getColumnWidth('__index__')}px` }} />}
            {fields.map((f) => (
              <col key={f.id} style={{ width: `${getColumnWidth(f.key)}px` }} />
            ))}
          </colgroup>
          <thead className="sticky top-0 z-10 shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
            <tr>
              {showIndexColumn && (
                <th
                  style={{ width: `${getColumnWidth('__index__')}px` }}
                  className={`relative select-none border-b border-r border-slate-200/90 px-2 py-2 text-center font-bold dark:border-slate-700 ${INDEX_HEADER_CLASS}`}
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
              )}
              {fields.map((f, colIdx) => {
                const theme = getColumnTheme(f.name, colIdx, f.dataType);
                return (
                  <th
                    key={f.id}
                    style={{ width: `${getColumnWidth(f.key)}px` }}
                    className={`relative truncate whitespace-nowrap border-b border-r border-slate-200/90 px-2.5 py-2 font-semibold last:border-r-0 dark:border-slate-700 ${theme.headerClass}`}
                    title={`${f.name} — drag right edge to resize width`}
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
            {rows.map((row, rIdx) => (
              <tr
                key={rIdx}
                style={rowHeightPx !== null ? { height: `${rowHeightPx}px` } : undefined}
                className={`group ${TABLE_ROW_STRIPE_CLASS} last:border-b-0`}
              >
                {showIndexColumn && (
                  <td className={`relative px-2 py-1.5 align-middle ${INDEX_CELL_CLASS}`}>
                    <span className={getRowIndexBadgeClass(rIdx + 1)}>{rIdx + 1}</span>
                    {showControls && (
                      <div
                        role="separator"
                        aria-orientation="horizontal"
                        aria-label={`Resize row ${rIdx + 1} height`}
                        title="Drag to change row height (double-click to reset)"
                        onMouseDown={(e) => handleStartRowResize(rIdx, e)}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setRowHeightPx(null);
                        }}
                        className={`absolute bottom-0 left-0 right-0 z-10 h-1.5 cursor-row-resize transition-colors ${
                          resizingRowIndex === rIdx
                            ? 'bg-indigo-500'
                            : 'bg-transparent group-hover:bg-indigo-300/60'
                        }`}
                      />
                    )}
                  </td>
                )}
                {fields.map((f, colIdx) => {
                  const raw = row[f.key];
                  const str = raw === null || raw === undefined || raw === '' ? '' : String(raw);
                  const theme = getColumnTheme(f.name, colIdx, f.dataType);
                  const isUrl =
                    /^https?:\/\//i.test(str) || theme.kind === 'url' || theme.kind === 'image';
                  const shouldWrap = wrapCells && !isUrl;
                  return (
                    <td
                      key={f.id}
                      title={str}
                      style={rowHeightPx !== null ? { height: `${rowHeightPx}px` } : undefined}
                      className={`border-r border-slate-200/70 px-2.5 py-1.5 text-slate-700 last:border-r-0 dark:border-slate-800/60 dark:text-slate-300 ${theme.cellTintClass} ${
                        shouldWrap
                          ? 'whitespace-normal break-words align-top leading-snug'
                          : 'truncate whitespace-nowrap align-middle'
                      }`}
                    >
                      <ColorizedTableCell value={str} theme={theme} wrap={shouldWrap} compact />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showControls && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize table box height"
          title="Drag vertically to change table height (double-click to reset)"
          onMouseDown={handleStartContainerResize}
          onDoubleClick={() => setContainerHeightPx(initialContainerHeight)}
          className="flex h-3 cursor-ns-resize items-center justify-center border-t border-slate-200 bg-slate-50/90 hover:bg-indigo-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-indigo-950/50"
        >
          <span className="h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
      )}
    </div>
  );
};
