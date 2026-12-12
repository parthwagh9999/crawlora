import ExcelJS from 'exceljs';
import type { ExtractedCellValue, ExtractedRecord, FieldSchema } from '@/types';
import {
  prepareExportDataset,
  readExportCellValue,
  type ExportTableInput,
  type ExtendedExportOptions,
  type PreparedExportDataset
} from './csv-tsv-txt';

type ExcelWorkbookCtor = typeof ExcelJS.Workbook;

function resolveWorkbookCtor(): ExcelWorkbookCtor {
  if (typeof ExcelJS?.Workbook === 'function') {
    return ExcelJS.Workbook;
  }
  const maybeDefault = (ExcelJS as unknown as { default?: { Workbook?: ExcelWorkbookCtor } })
    .default;
  if (maybeDefault && typeof maybeDefault.Workbook === 'function') {
    return maybeDefault.Workbook;
  }
  throw new Error('ExcelJS Workbook constructor is unavailable');
}

/**
 * Sanitizes an Excel worksheet name to satisfy Excel's 31-char limit and forbidden characters.
 */
export function sanitizeWorksheetName(
  rawName: string,
  usedNames: Set<string>
): string {
  const cleaned = rawName
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = (cleaned || 'Sheet').slice(0, 31);

  if (!usedNames.has(base.toLowerCase())) {
    usedNames.add(base.toLowerCase());
    return base;
  }

  let counter = 2;
  while (counter < 1000) {
    const suffix = ` (${counter})`;
    const candidate = `${base.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
    if (!usedNames.has(candidate.toLowerCase())) {
      usedNames.add(candidate.toLowerCase());
      return candidate;
    }
    counter += 1;
  }

  const fallback = `Sheet_${usedNames.size + 1}`.slice(0, 31);
  usedNames.add(fallback.toLowerCase());
  return fallback;
}

function toExcelTypedValue(
  rawValue: ExtractedCellValue,
  dataType: FieldSchema['dataType']
): { value: string | number | boolean | Date | null; numFmt?: string } {
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return { value: null };
  }
  if (typeof rawValue === 'boolean') {
    return { value: rawValue };
  }
  if (typeof rawValue === 'number') {
    return {
      value: rawValue,
      numFmt: dataType === 'currency' ? '#,##0.00' : undefined
    };
  }

  const text = String(rawValue).trim();
  if (!text) {
    return { value: null };
  }

  if (dataType === 'currency') {
    const stripped = text.replace(/[$€£¥₹,\s]/g, '');
    if (/^[+-]?\d+(\.\d+)?$/.test(stripped)) {
      const num = Number(stripped);
      if (Number.isFinite(num)) {
        return { value: num, numFmt: '$#,##0.00' };
      }
    }
  }

  if (dataType === 'number' || dataType === 'rating') {
    const normalized = text.replace(/,/g, '');
    if (/^[+-]?\d+(\.\d+)?$/.test(normalized)) {
      const num = Number(normalized);
      if (Number.isFinite(num)) {
        return { value: num };
      }
    }
  }

  if (dataType === 'date') {
    // Parse ISO YYYY-MM-DD strictly in UTC to prevent timezone date drift
    const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
    if (isoMatch) {
      const dt = new Date(
        Date.UTC(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]))
      );
      if (!Number.isNaN(dt.getTime())) {
        return { value: dt, numFmt: 'yyyy-mm-dd' };
      }
    }
    const parsedMs = Date.parse(text);
    if (!Number.isNaN(parsedMs)) {
      return { value: new Date(parsedMs), numFmt: 'yyyy-mm-dd' };
    }
  }

  // Also detect pure ISO dates or clean numeric strings even when field dataType is 'text'
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const parts = text.split('-').map(Number);
    const dt = new Date(Date.UTC(parts[0] ?? 2000, (parts[1] ?? 1) - 1, parts[2] ?? 1));
    if (!Number.isNaN(dt.getTime())) {
      return { value: dt, numFmt: 'yyyy-mm-dd' };
    }
  }

  if (dataType === 'text' && /^-?\d+(?:\.\d+)?$/.test(text) && !/^0\d+/.test(text)) {
    const num = Number(text);
    if (Number.isFinite(num)) {
      return { value: num };
    }
  }

  return { value: text };
}

function getColumnLetter(colNumber: number): string {
  let num = colNumber;
  let letters = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    num = Math.floor((num - 1) / 26);
  }
  return letters || 'A';
}

function populateWorksheet(
  workbook: ExcelJS.Workbook,
  dataset: PreparedExportDataset,
  sheetName: string,
  options: ExtendedExportOptions
): void {
  const includeHeaders = options.includeHeaders !== false;
  const freezeHeader = options.xlsxFreezeHeader !== false && includeHeaders;
  const autoFilter = options.xlsxAutoFilter !== false && includeHeaders;
  const valueMode = options.valueMode ?? 'cleaned';

  const worksheet = workbook.addWorksheet(sheetName, {
    views: freezeHeader ? [{ state: 'frozen', ySplit: 1 }] : []
  });

  const colWidths = dataset.columns.map((c) => Math.max(10, c.name.length + 4));

  if (includeHeaders && dataset.columns.length > 0) {
    const headerRow = worksheet.addRow(dataset.columns.map((c) => c.name));
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.font = {
        bold: true,
        color: { argb: 'FFF8FAFC' },
        size: 11
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E293B' }
      };
      cell.alignment = {
        vertical: 'middle',
        horizontal: 'left'
      };
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FF334155' } }
      };
    });
  }

  for (const record of dataset.records) {
    const rowValues: Array<string | number | boolean | Date | null> = [];
    const numFmts: Array<string | undefined> = [];

    dataset.columns.forEach((col, colIdx) => {
      const rawCell = readExportCellValue(record, col.key, valueMode);
      const typed = toExcelTypedValue(rawCell, col.dataType);
      rowValues.push(typed.value);
      numFmts.push(typed.numFmt);

      const displayLen =
        typed.value instanceof Date
          ? 12
          : typed.value === null
            ? 0
            : String(typed.value).length + 3;
      const currentWidth = colWidths[colIdx] ?? 12;
      if (displayLen > currentWidth) {
        colWidths[colIdx] = Math.min(52, displayLen);
      }
    });

    const row = worksheet.addRow(rowValues);
    row.eachCell((cell, colNumber) => {
      const fmt = numFmts[colNumber - 1];
      if (fmt) {
        cell.numFmt = fmt;
      }
      cell.alignment = { vertical: 'middle', wrapText: false };
    });
  }

  // Apply clamped column widths
  dataset.columns.forEach((_, idx) => {
    const column = worksheet.getColumn(idx + 1);
    column.width = Math.min(52, Math.max(10, colWidths[idx] ?? 14));
  });

  if (autoFilter && dataset.columns.length > 0) {
    const lastCol = getColumnLetter(dataset.columns.length);
    const lastRow = Math.max(1, dataset.records.length + (includeHeaders ? 1 : 0));
    worksheet.autoFilter = `A1:${lastCol}${lastRow}`;
  }
}

function appendMetadataWorksheet(
  workbook: ExcelJS.Workbook,
  datasets: PreparedExportDataset[],
  usedNames: Set<string>
): void {
  const sheetName = sanitizeWorksheetName('Metadata', usedNames);
  const ws = workbook.addWorksheet(sheetName);
  const header = ws.addRow(['Property', 'Value']);
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFF8FAFC' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E293B' }
    };
  });

  for (const ds of datasets) {
    ws.addRow(['Table', ds.metadata.name]);
    ws.addRow(['Source URL', ds.metadata.sourceUrl || 'N/A']);
    ws.addRow(['Domain', ds.metadata.domain]);
    ws.addRow(['Extracted At', ds.metadata.extractedAt || 'N/A']);
    ws.addRow(['Exported At', ds.metadata.exportedAt]);
    ws.addRow(['Row Count', ds.metadata.rowCount]);
    ws.addRow([
      'Fields',
      ds.metadata.fields.map((f) => `${f.name} (${f.dataType})`).join(', ')
    ]);
    ws.addRow([]);
  }

  ws.getColumn(1).width = 20;
  ws.getColumn(2).width = 64;
}

/**
 * Generates an `.xlsx` workbook buffer (Uint8Array) for a single table.
 */
export async function exportToXlsx(
  records: ExtractedRecord[],
  fields: FieldSchema[],
  options: ExtendedExportOptions
): Promise<Uint8Array> {
  const dataset = prepareExportDataset(
    records,
    fields,
    options,
    options.xlsxSheetName || options.tableName || 'Extracted Data'
  );
  return exportTablesToXlsxWorkbook([dataset], options);
}

/**
 * Generates a multi-worksheet `.xlsx` workbook buffer (Uint8Array) from multiple tables.
 */
export async function exportMultiTableToXlsx(
  tables: ExportTableInput[],
  options: ExtendedExportOptions
): Promise<Uint8Array> {
  const datasets = tables.map((table) =>
    prepareExportDataset(
      table.records,
      table.fields,
      {
        ...options,
        sourceUrl: table.sourceUrl ?? options.sourceUrl,
        extractedAt: table.extractedAt ?? options.extractedAt
      },
      table.name
    )
  );
  return exportTablesToXlsxWorkbook(datasets, options);
}

async function exportTablesToXlsxWorkbook(
  datasets: PreparedExportDataset[],
  options: ExtendedExportOptions
): Promise<Uint8Array> {
  const WorkbookCtor = resolveWorkbookCtor();
  const workbook = new WorkbookCtor();
  workbook.creator = 'Crawlora';
  workbook.created = new Date();

  const usedNames = new Set<string>();
  const targetDatasets =
    datasets.length > 0
      ? datasets
      : [prepareExportDataset([], [], options, options.xlsxSheetName || 'Sheet1')];

  for (const ds of targetDatasets) {
    const safeName = sanitizeWorksheetName(ds.name || 'Data', usedNames);
    populateWorksheet(workbook, ds, safeName, options);
  }

  if (options.includeMetadata) {
    appendMetadataWorksheet(workbook, targetDatasets, usedNames);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return buffer instanceof Uint8Array
    ? buffer
    : new Uint8Array(buffer as ArrayBuffer);
}
