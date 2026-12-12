import type {
  ExportFormat,
  ExportOptions,
  ExtractedCellValue,
  ExtractedRecord,
  FieldSchema
} from '@/types';

export type ExportValueMode = 'cleaned' | 'raw';

export type TxtExportLayout = 'labeled' | 'blocks' | 'tab-separated' | 'table';

export interface ExtendedExportOptions extends ExportOptions {
  selectedRecordIds?: string[];
  valueMode?: ExportValueMode;
  txtLayout?: TxtExportLayout;
  sourceUrl?: string;
  extractedAt?: number | string;
  domain?: string;
  tableName?: string;
  stripTracking?: boolean;
  jsonStructure?: 'array' | 'structured';
}

export interface ExportTableInput {
  name: string;
  records: ExtractedRecord[];
  fields: FieldSchema[];
  sourceUrl?: string;
  extractedAt?: number | string;
}

export interface ExportMetadataBlock {
  name: string;
  sourceUrl: string;
  domain: string;
  extractedAt: string;
  exportedAt: string;
  rowCount: number;
  fields: Array<{ key: string; name: string; dataType: string }>;
}

export interface ResolvedExportColumn {
  key: string;
  name: string;
  dataType: FieldSchema['dataType'];
}

export interface PreparedExportDataset {
  name: string;
  columns: ResolvedExportColumn[];
  records: ExtractedRecord[];
  metadata: ExportMetadataBlock;
}

const MIME_TYPES: Record<ExportFormat, string> = {
  csv: 'text/csv;charset=utf-8',
  tsv: 'text/tab-separated-values;charset=utf-8',
  txt: 'text/plain;charset=utf-8',
  json: 'application/json;charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  html: 'text/html;charset=utf-8',
  xml: 'application/xml;charset=utf-8',
  md: 'text/markdown;charset=utf-8'
};

export function getMimeTypeForFormat(format: ExportFormat): string {
  return MIME_TYPES[format] ?? 'application/octet-stream';
}

export function getUtf8ByteSize(data: string | Uint8Array): number {
  if (typeof data !== 'string') {
    return data.byteLength;
  }
  return new TextEncoder().encode(data).byteLength;
}

/**
 * Resolves and orders export columns according to `selectedFields` and `fields` schema.
 */
export function resolveExportColumns(
  records: ExtractedRecord[],
  fields: FieldSchema[],
  selectedFields?: string[]
): ResolvedExportColumn[] {
  const schemaMap = new Map<string, FieldSchema>();
  for (const field of fields) {
    schemaMap.set(field.key, field);
  }

  let keys: string[];
  if (selectedFields && selectedFields.length > 0) {
    keys = selectedFields;
  } else if (fields.length > 0) {
    keys = fields.filter((f) => f.enabled !== false).map((f) => f.key);
    if (keys.length === 0) {
      keys = fields.map((f) => f.key);
    }
  } else {
    const inferred = new Set<string>();
    for (const rec of records) {
      for (const k of Object.keys(rec.values)) {
        inferred.add(k);
      }
    }
    keys = Array.from(inferred);
  }

  return keys.map((key) => {
    const schema = schemaMap.get(key);
    return {
      key,
      name: schema?.name || key,
      dataType: schema?.dataType ?? 'text'
    };
  });
}

/**
 * Filters records to selectedRecordIds when specified.
 */
export function filterExportRecords(
  records: ExtractedRecord[],
  selectedRecordIds?: string[]
): ExtractedRecord[] {
  if (!selectedRecordIds || selectedRecordIds.length === 0) {
    return records;
  }
  const idSet = new Set(selectedRecordIds);
  return records.filter((r) => idSet.has(r.id));
}

/**
 * Reads either cleaned or raw value for a given field key.
 */
export function readExportCellValue(
  record: ExtractedRecord,
  key: string,
  valueMode: ExportValueMode = 'cleaned'
): ExtractedCellValue {
  if (
    valueMode === 'raw' &&
    record.rawValues &&
    record.rawValues[key] !== undefined
  ) {
    return record.rawValues[key];
  }
  const value = record.values[key];
  return value === undefined ? null : value;
}

function formatCellAsText(value: ExtractedCellValue): string {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value);
}

/**
 * Renders filename templates supporting `{domain}`, `{date}`, `{time}`, `{datetime}`,
 * `{name}`, `{table}`, `{format}`, and `{count}`, and ensures the proper extension.
 */
export function renderExportFilename(
  template: string,
  format: ExportFormat,
  context: {
    domain?: string;
    name?: string;
    table?: string;
    count?: number;
    now?: Date;
  } = {}
): string {
  const now = context.now ?? new Date();
  const isoDate = now.toISOString().slice(0, 10);
  const isoTime = now.toISOString().slice(11, 19).replace(/:/g, '-');
  const domain = (context.domain || 'crawlora').replace(/^www\./, '');
  const name = context.name || 'export';
  const table = context.table || name;

  const rawTemplate = template.trim() || `{domain}_{name}_{date}`;

  let rendered = rawTemplate
    .replace(/\{domain\}/gi, domain)
    .replace(/\{date\}/gi, isoDate)
    .replace(/\{time\}/gi, isoTime)
    .replace(/\{datetime\}/gi, `${isoDate}_${isoTime}`)
    .replace(/\{name\}/gi, name)
    .replace(/\{table\}/gi, table)
    .replace(/\{format\}/gi, format)
    .replace(/\{count\}/gi, String(context.count ?? 0));

  rendered = rendered
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '');

  if (!rendered) {
    rendered = `crawlora_export_${isoDate}`;
  }

  const ext = `.${format.toLowerCase()}`;
  if (!rendered.toLowerCase().endsWith(ext)) {
    rendered = `${rendered}${ext}`;
  }

  return rendered;
}

/**
 * Prepares a normalized dataset and metadata block for any exporter.
 */
export function prepareExportDataset(
  records: ExtractedRecord[],
  fields: FieldSchema[],
  options: ExtendedExportOptions,
  tableNameOverride?: string
): PreparedExportDataset {
  const filteredRecords = filterExportRecords(records, options.selectedRecordIds);
  const columns = resolveExportColumns(
    filteredRecords,
    fields,
    options.selectedFields
  );

  const firstRecord = filteredRecords[0];
  const sourceUrl = options.sourceUrl ?? firstRecord?.sourceUrl ?? '';
  let domain = options.domain ?? '';
  if (!domain && sourceUrl) {
    try {
      domain = new URL(sourceUrl).hostname;
    } catch {
      domain = 'local';
    }
  }
  if (!domain) {
    domain = 'crawlora';
  }

  const extractedTs = options.extractedAt ?? firstRecord?.extractedAt;
  const extractedAt =
    typeof extractedTs === 'number'
      ? new Date(extractedTs).toISOString()
      : extractedTs || '';

  const name = tableNameOverride || options.tableName || options.xlsxSheetName || 'data';

  return {
    name,
    columns,
    records: filteredRecords,
    metadata: {
      name,
      sourceUrl,
      domain,
      extractedAt,
      exportedAt: new Date().toISOString(),
      rowCount: filteredRecords.length,
      fields: columns.map((c) => ({
        key: c.key,
        name: c.name,
        dataType: c.dataType
      }))
    }
  };
}

/**
 * RFC 4180 cell quoting for CSV and TSV serialization.
 */
export function escapeDelimitedCell(value: string, delimiter: string): string {
  const mustQuote =
    value.includes(delimiter) ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r');

  if (!mustQuote) {
    return value;
  }
  return `"${value.replace(/"/g, '""')}"`;
}

function serializeDelimited(
  dataset: PreparedExportDataset,
  delimiter: string,
  options: ExtendedExportOptions
): string {
  const lines: string[] = [];
  const valueMode = options.valueMode ?? 'cleaned';

  if (options.includeMetadata) {
    lines.push(`# Crawlora Export: ${dataset.metadata.name}`);
    if (dataset.metadata.sourceUrl) {
      lines.push(`# Source URL: ${dataset.metadata.sourceUrl}`);
    }
    if (dataset.metadata.extractedAt) {
      lines.push(`# Extracted At: ${dataset.metadata.extractedAt}`);
    }
    lines.push(`# Exported At: ${dataset.metadata.exportedAt}`);
    lines.push(`# Rows: ${dataset.metadata.rowCount}`);
  }

  if (options.includeHeaders !== false) {
    lines.push(
      dataset.columns
        .map((col) => escapeDelimitedCell(col.name, delimiter))
        .join(delimiter)
    );
  }

  for (const record of dataset.records) {
    const row = dataset.columns.map((col) => {
      const val = readExportCellValue(record, col.key, valueMode);
      return escapeDelimitedCell(formatCellAsText(val), delimiter);
    });
    lines.push(row.join(delimiter));
  }

  const content = lines.join('\r\n');
  return options.bomForUtf8 ? `\uFEFF${content}` : content;
}

/**
 * Serializes records to RFC 4180 CSV with configurable delimiter and optional UTF-8 BOM.
 */
export function exportToCsv(
  records: ExtractedRecord[],
  fields: FieldSchema[],
  options: ExtendedExportOptions
): string {
  const dataset = prepareExportDataset(records, fields, options);
  const delimiter = options.delimiter || ',';
  return serializeDelimited(dataset, delimiter, options);
}

/**
 * Serializes records to strict UTF-8 TSV (`\t` delimited).
 */
export function exportToTsv(
  records: ExtractedRecord[],
  fields: FieldSchema[],
  options: ExtendedExportOptions
): string {
  const dataset = prepareExportDataset(records, fields, options);
  return serializeDelimited(dataset, '\t', {
    ...options,
    bomForUtf8: false
  });
}

/**
 * Serializes records to plain text in `labeled`/`blocks`, `tab-separated`, or aligned `table` mode.
 */
export function exportToTxt(
  records: ExtractedRecord[],
  fields: FieldSchema[],
  options: ExtendedExportOptions
): string {
  const dataset = prepareExportDataset(records, fields, options);
  const valueMode = options.valueMode ?? 'cleaned';
  const layout: TxtExportLayout =
    options.txtLayout ?? (options.delimiter === '\t' ? 'tab-separated' : 'labeled');

  const headerLines: string[] = [];
  if (options.includeMetadata) {
    headerLines.push(`CRAWLORA EXPORT — ${dataset.metadata.name}`);
    if (dataset.metadata.sourceUrl) {
      headerLines.push(`Source URL: ${dataset.metadata.sourceUrl}`);
    }
    if (dataset.metadata.extractedAt) {
      headerLines.push(`Extracted At: ${dataset.metadata.extractedAt}`);
    }
    headerLines.push(`Exported At: ${dataset.metadata.exportedAt}`);
    headerLines.push(`Records: ${dataset.metadata.rowCount}`);
    headerLines.push('='.repeat(48));
  }

  if (layout === 'tab-separated') {
    const tsv = serializeDelimited(dataset, options.delimiter || '\t', {
      ...options,
      includeMetadata: false,
      bomForUtf8: false
    });
    return [...headerLines, tsv].join('\n');
  }

  if (layout === 'table') {
    const widths = dataset.columns.map((col) => {
      let max = col.name.length;
      for (const rec of dataset.records) {
        const text = formatCellAsText(readExportCellValue(rec, col.key, valueMode));
        if (text.length > max) {
          max = Math.min(60, text.length);
        }
      }
      return Math.max(4, max);
    });

    const formatRow = (vals: string[]): string =>
      vals
        .map((v, idx) => {
          const w = widths[idx] ?? 12;
          const clean = v.replace(/\r?\n/g, ' ');
          return clean.length > w
            ? `${clean.slice(0, Math.max(1, w - 1))}…`
            : clean.padEnd(w, ' ');
        })
        .join(' | ');

    const rows: string[] = [...headerLines];
    if (options.includeHeaders !== false && dataset.columns.length > 0) {
      rows.push(formatRow(dataset.columns.map((c) => c.name)));
      rows.push(widths.map((w) => '-'.repeat(w)).join('-+-'));
    }
    for (const rec of dataset.records) {
      rows.push(
        formatRow(
          dataset.columns.map((c) =>
            formatCellAsText(readExportCellValue(rec, c.key, valueMode))
          )
        )
      );
    }
    return rows.join('\n');
  }

  // Default: 'labeled' / 'blocks' structured plain-text records
  const blocks: string[] = [];
  if (headerLines.length > 0) {
    blocks.push(headerLines.join('\n'));
  }

  dataset.records.forEach((record, index) => {
    const lines = [`--- Record ${index + 1} ---`];
    for (const col of dataset.columns) {
      const val = formatCellAsText(readExportCellValue(record, col.key, valueMode));
      lines.push(`${col.name}: ${val}`);
    }
    blocks.push(lines.join('\n'));
  });

  return blocks.join('\n\n');
}
