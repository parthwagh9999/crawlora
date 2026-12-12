import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';

export interface ResizableColumnSpec {
  key: string;
  name: string;
  dataType?: string;
}

export interface UseResizableColumnsOptions<T> {
  columns: ResizableColumnSpec[];
  rows: T[];
  getCellValue: (row: T, key: string) => unknown;
  indexColumnWidth?: number;
  minWidth?: number;
  maxWidth?: number;
  initialMaxWidth?: number;
  resetToken?: string | number | null;
}

let measureCanvasCtx: CanvasRenderingContext2D | null | undefined;

function measurePixelTextWidth(text: string, font: string): number {
  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
  if (!isJsdom && typeof document !== 'undefined') {
    try {
      if (measureCanvasCtx === undefined) {
        const canvas = document.createElement('canvas');
        measureCanvasCtx = canvas.getContext('2d');
      }
      if (measureCanvasCtx) {
        measureCanvasCtx.font = font;
        return measureCanvasCtx.measureText(text).width;
      }
    } catch {
      // Fallback below in environments without canvas 2D (e.g., JSDOM)
    }
  }
  return text.length * 7.2;
}

export function computeFittedColumnWidth<T>(
  col: ResizableColumnSpec,
  rows: T[],
  getCellValue: (row: T, key: string) => unknown,
  minWidth = 72,
  maxWidth = 680
): number {
  const headerPx = measurePixelTextWidth(col.name || col.key, '600 12px sans-serif') + 48;
  let widest = headerPx;

  const sampleLimit = Math.min(rows.length, 80);
  for (let i = 0; i < sampleLimit; i += 1) {
    const raw = getCellValue(rows[i] as T, col.key);
    if (raw === null || raw === undefined) continue;
    const str = String(raw).trim();
    if (!str) continue;
    const clipped = str.length > 120 ? str.slice(0, 120) : str;
    const w = measurePixelTextWidth(clipped, '400 12px sans-serif') + 28;
    if (w > widest) widest = w;
  }

  return Math.round(Math.max(minWidth, Math.min(maxWidth, widest)));
}

export function useResizableColumns<T>({
  columns,
  rows,
  getCellValue,
  indexColumnWidth = 52,
  minWidth = 56,
  maxWidth = 1200,
  initialMaxWidth = 280,
  resetToken = null
}: UseResizableColumnsOptions<T>) {
  const [customWidths, setCustomWidths] = useState<Record<string, number>>({});
  const [resizingCol, setResizingCol] = useState<{ key: string; width: number } | null>(null);
  const justResizedRef = useRef(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    setCustomWidths({});
  }, [resetToken]);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
    };
  }, []);

  const defaultWidths = useMemo(() => {
    const map: Record<string, number> = { __index__: indexColumnWidth };
    for (const col of columns) {
      map[col.key] = computeFittedColumnWidth(col, rows, getCellValue, 88, initialMaxWidth);
    }
    return map;
  }, [columns, rows, getCellValue, indexColumnWidth, initialMaxWidth]);

  const getColumnWidth = useCallback(
    (key: string): number => {
      const custom = customWidths[key];
      if (typeof custom === 'number' && Number.isFinite(custom)) {
        return custom;
      }
      return defaultWidths[key] ?? (key === '__index__' ? indexColumnWidth : 150);
    },
    [customWidths, defaultWidths, indexColumnWidth]
  );

  const getTotalTableWidth = useCallback(
    (visibleKeys: string[], includeIndex = true): number => {
      let total = includeIndex ? getColumnWidth('__index__') : 0;
      for (const k of visibleKeys) {
        total += getColumnWidth(k);
      }
      return total;
    },
    [getColumnWidth]
  );

  const startResize = useCallback(
    (key: string, event: React.MouseEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();

      cleanupRef.current?.();

      const startX = event.clientX;
      const startWidth = getColumnWidth(key);
      const effectiveMin = key === '__index__' ? 40 : minWidth;

      const prevCursor = document.body.style.cursor;
      const prevSelect = document.body.style.userSelect;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      setResizingCol({ key, width: startWidth });

      const onMouseMove = (moveEvt: MouseEvent) => {
        const delta = moveEvt.clientX - startX;
        const nextWidth = Math.round(Math.max(effectiveMin, Math.min(maxWidth, startWidth + delta)));
        setCustomWidths((prev) => ({ ...prev, [key]: nextWidth }));
        setResizingCol({ key, width: nextWidth });
      };

      const finish = () => {
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', finish);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevSelect;
        cleanupRef.current = null;
        setResizingCol(null);
        justResizedRef.current = true;
        window.setTimeout(() => {
          justResizedRef.current = false;
        }, 160);
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', finish);
      cleanupRef.current = finish;
    },
    [getColumnWidth, maxWidth, minWidth]
  );

  const autoFitColumn = useCallback(
    (key: string) => {
      if (key === '__index__') {
        const idxWidth = Math.max(44, Math.min(120, String(rows.length).length * 9 + 28));
        setCustomWidths((prev) => ({ ...prev, __index__: idxWidth }));
        return;
      }
      const col = columns.find((c) => c.key === key);
      if (!col) return;
      const fitted = computeFittedColumnWidth(col, rows, getCellValue, 72, 760);
      setCustomWidths((prev) => ({ ...prev, [key]: fitted }));
    },
    [columns, rows, getCellValue]
  );

  const autoFitAllColumns = useCallback(() => {
    const next: Record<string, number> = {
      __index__: Math.max(44, Math.min(120, String(rows.length).length * 9 + 28))
    };
    for (const col of columns) {
      next[col.key] = computeFittedColumnWidth(col, rows, getCellValue, 72, 680);
    }
    setCustomWidths(next);
  }, [columns, rows, getCellValue]);

  const resetColumnWidths = useCallback(() => {
    setCustomWidths({});
  }, []);

  const hasCustomWidths = Object.keys(customWidths).length > 0;

  return {
    colWidths: customWidths,
    resizingCol,
    hasCustomWidths,
    getColumnWidth,
    getTotalTableWidth,
    startResize,
    autoFitColumn,
    autoFitAllColumns,
    resetColumnWidths,
    wasJustResized: () => justResizedRef.current
  };
}
