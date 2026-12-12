import type {
  ExportFormat,
  ExportResult,
  ExtractedRecord,
  FieldSchema
} from '@/types';
import {
  exportToCsv,
  exportToTsv,
  exportToTxt,
  getMimeTypeForFormat,
  getUtf8ByteSize,
  prepareExportDataset,
  readExportCellValue,
  renderExportFilename,
  type ExportTableInput,
  type ExtendedExportOptions
} from './csv-tsv-txt';
import {
  exportMultiTableToHtml,
  exportMultiTableToJson,
  exportMultiTableToMarkdown,
  exportMultiTableToXml,
  exportToHtml,
  exportToJson,
  exportToMarkdown,
  exportToXml
} from './markup-exporters';
import { exportMultiTableToXlsx, exportToXlsx } from './xlsx-exporter';

export interface ExportArtifact extends ExportResult {
  data: string | Uint8Array;
}

export interface ExportPreviewResult {
  format: ExportFormat;
  filename: string;
  previewText: string;
  totalRows: number;
  previewedRows: number;
  columnNames: string[];
  sheetSummary?: {
    sheetName: string;
    columns: number;
    rows: number;
    frozenHeader: boolean;
    autoFilter: boolean;
  };
}

export interface MultiTableExportOptions extends ExtendedExportOptions {
  combineMode?: 'single-workbook' | 'separate-files';
}

/**
 * Generates an ExportArtifact (with serialized string or Uint8Array payload) for any of the 8 formats.
 */
export async function exportData(
  records: ExtractedRecord[],
  fields: FieldSchema[],
  options: ExtendedExportOptions
): Promise<ExportArtifact> {
  const prepared = prepareExportDataset(records, fields, options);
  const filename = renderExportFilename(options.filename, options.format, {
    domain: prepared.metadata.domain,
    name: options.tableName || prepared.metadata.name,
    table: prepared.metadata.name,
    count: prepared.records.length
  });

  let data: string | Uint8Array;

  switch (options.format) {
    case 'csv':
      data = exportToCsv(records, fields, options);
      break;
    case 'tsv':
      data = exportToTsv(records, fields, options);
      break;
    case 'txt':
      data = exportToTxt(records, fields, options);
      break;
    case 'json':
      data = exportToJson(records, fields, options);
      break;
    case 'xlsx':
      data = await exportToXlsx(records, fields, options);
      break;
    case 'html':
      data = exportToHtml(records, fields, options);
      break;
    case 'xml':
      data = exportToXml(records, fields, options);
      break;
    case 'md':
      data = exportToMarkdown(records, fields, options);
      break;
    default: {
      const exhaustive: never = options.format;
      throw new Error(`Unsupported export format: ${String(exhaustive)}`);
    }
  }

  return {
    success: true,
    format: options.format,
    filename,
    rowCount: prepared.records.length,
    byteSize: getUtf8ByteSize(data),
    mimeType: getMimeTypeForFormat(options.format),
    data
  };
}

/**
 * Exports multiple tables either into a single combined artifact (multi-sheet XLSX,
 * multi-section HTML/MD/JSON/XML) or into separate ExportArtifacts (one per table).
 */
export async function exportMultiTable(
  tables: ExportTableInput[],
  options: MultiTableExportOptions
): Promise<ExportArtifact[]> {
  const combineMode = options.combineMode ?? 'single-workbook';

  if (
    combineMode === 'separate-files' ||
    options.format === 'csv' ||
    options.format === 'tsv' ||
    options.format === 'txt'
  ) {
    const artifacts: ExportArtifact[] = [];
    for (const table of tables) {
      const artifact = await exportData(table.records, table.fields, {
        ...options,
        tableName: table.name,
        xlsxSheetName: table.name,
        sourceUrl: table.sourceUrl ?? options.sourceUrl,
        extractedAt: table.extractedAt ?? options.extractedAt
      });
      artifacts.push(artifact);
    }
    return artifacts;
  }

  const totalRows = tables.reduce((sum, t) => sum + t.records.length, 0);
  const firstDomain = (() => {
    try {
      return new URL(tables[0]?.sourceUrl ?? options.sourceUrl ?? '').hostname;
    } catch {
      return options.domain || 'crawlora';
    }
  })();

  const filename = renderExportFilename(options.filename, options.format, {
    domain: firstDomain,
    name: options.tableName || 'tables',
    table: 'all_tables',
    count: totalRows
  });

  let data: string | Uint8Array;
  switch (options.format) {
    case 'xlsx':
      data = await exportMultiTableToXlsx(tables, options);
      break;
    case 'json':
      data = exportMultiTableToJson(tables, options);
      break;
    case 'html':
      data = exportMultiTableToHtml(tables, options);
      break;
    case 'xml':
      data = exportMultiTableToXml(tables, options);
      break;
    case 'md':
      data = exportMultiTableToMarkdown(tables, options);
      break;
    default:
      data = exportMultiTableToJson(tables, options);
      break;
  }

  return [
    {
      success: true,
      format: options.format,
      filename,
      rowCount: totalRows,
      byteSize: getUtf8ByteSize(data),
      mimeType: getMimeTypeForFormat(options.format),
      data
    }
  ];
}

/**
 * Synchronously generates a fast live export preview for the first `maxPreviewRows` rows.
 */
export function generateExportPreview(
  records: ExtractedRecord[],
  fields: FieldSchema[],
  options: ExtendedExportOptions,
  maxPreviewRows = 10
): ExportPreviewResult {
  const prepared = prepareExportDataset(records, fields, options);
  const slice = prepared.records.slice(0, Math.max(1, maxPreviewRows));
  const filename = renderExportFilename(options.filename, options.format, {
    domain: prepared.metadata.domain,
    name: options.tableName || prepared.metadata.name,
    table: prepared.metadata.name,
    count: prepared.records.length
  });

  const columnNames = prepared.columns.map((c) => c.name);
  const previewOptions: ExtendedExportOptions = {
    ...options,
    selectedRecordIds: undefined
  };

  if (options.format === 'xlsx') {
    const valueMode = options.valueMode ?? 'cleaned';
    const sheetName = options.xlsxSheetName || prepared.name || 'Data';
    const previewLines = [
      `Workbook Sheet: "${sheetName}" (${prepared.columns.length} cols × ${prepared.records.length} rows)`,
      `Freeze Header: ${options.xlsxFreezeHeader !== false ? 'Yes (row 1)' : 'No'} | AutoFilter: ${options.xlsxAutoFilter !== false ? 'Enabled' : 'Disabled'}`,
      '',
      columnNames.join('\t'),
      ...slice.map((rec) =>
        prepared.columns
          .map((col) => {
            const val = readExportCellValue(rec, col.key, valueMode);
            return val === null || val === undefined ? '' : String(val);
          })
          .join('\t')
      )
    ];

    return {
      format: 'xlsx',
      filename,
      previewText: previewLines.join('\n'),
      totalRows: prepared.records.length,
      previewedRows: slice.length,
      columnNames,
      sheetSummary: {
        sheetName,
        columns: prepared.columns.length,
        rows: prepared.records.length,
        frozenHeader: options.xlsxFreezeHeader !== false,
        autoFilter: options.xlsxAutoFilter !== false
      }
    };
  }

  let previewText: string;
  switch (options.format) {
    case 'csv':
      previewText = exportToCsv(slice, fields, previewOptions);
      break;
    case 'tsv':
      previewText = exportToTsv(slice, fields, previewOptions);
      break;
    case 'txt':
      previewText = exportToTxt(slice, fields, previewOptions);
      break;
    case 'json':
      previewText = exportToJson(slice, fields, previewOptions);
      break;
    case 'html':
      previewText = exportToHtml(slice, fields, previewOptions);
      break;
    case 'xml':
      previewText = exportToXml(slice, fields, previewOptions);
      break;
    case 'md':
      previewText = exportToMarkdown(slice, fields, previewOptions);
      break;
    default:
      previewText = '';
  }

  return {
    format: options.format,
    filename,
    previewText,
    totalRows: prepared.records.length,
    previewedRows: slice.length,
    columnNames
  };
}

/**
 * Triggers a local file download in Chrome extensions (`chrome.downloads`) or standard browser DOM.
 */
export async function downloadExportArtifact(
  artifact: ExportArtifact,
  options?: { saveAs?: boolean }
): Promise<boolean> {
  const blobPart: BlobPart =
    typeof artifact.data === 'string'
      ? artifact.data
      : (artifact.data.buffer.slice(
          artifact.data.byteOffset,
          artifact.data.byteOffset + artifact.data.byteLength
        ) as ArrayBuffer);

  const blob = new Blob([blobPart], { type: artifact.mimeType });
  const objectUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(blob)
      : null;

  if (!objectUrl) {
    return false;
  }

  try {
    if (
      typeof globalThis.chrome !== 'undefined' &&
      globalThis.chrome.downloads &&
      typeof globalThis.chrome.downloads.download === 'function'
    ) {
      await globalThis.chrome.downloads.download({
        url: objectUrl,
        filename: artifact.filename,
        saveAs: options?.saveAs ?? false
      });
      setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
      return true;
    }

    if (typeof document !== 'undefined') {
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = artifact.filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 5_000);
      return true;
    }

    URL.revokeObjectURL(objectUrl);
    return false;
  } catch {
    URL.revokeObjectURL(objectUrl);
    return false;
  }
}
