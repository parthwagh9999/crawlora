import type {
  ExtractedCellValue,
  ExtractedRecord,
  FieldSchema
} from '@/types';
import {
  prepareExportDataset,
  readExportCellValue,
  type ExportTableInput,
  type ExtendedExportOptions,
  type PreparedExportDataset
} from './csv-tsv-txt';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Sanitizes an arbitrary column key or element name into a valid XML tag name.
 */
export function sanitizeXmlTagName(raw: string, fallback = 'field'): string {
  let cleaned = raw
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_.-]/g, '_');

  if (!cleaned) {
    cleaned = fallback;
  }
  if (/^[^a-zA-Z_]/.test(cleaned) || /^xml/i.test(cleaned)) {
    cleaned = `_${cleaned}`;
  }
  return cleaned;
}

function escapeMarkdownCell(value: ExtractedCellValue): string {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value)
    .replace(/\r?\n/g, '<br>')
    .replace(/\|/g, '\\|');
}

function buildRecordObject(
  record: ExtractedRecord,
  dataset: PreparedExportDataset,
  valueMode: 'cleaned' | 'raw'
): Record<string, ExtractedCellValue> {
  const obj: Record<string, ExtractedCellValue> = {};
  for (const col of dataset.columns) {
    obj[col.key] = readExportCellValue(record, col.key, valueMode);
  }
  return obj;
}

/**
 * Serializes records to JSON (plain array or structured metadata+records object).
 */
export function exportToJson(
  records: ExtractedRecord[],
  fields: FieldSchema[],
  options: ExtendedExportOptions
): string {
  const dataset = prepareExportDataset(records, fields, options);
  const valueMode = options.valueMode ?? 'cleaned';
  const space = options.jsonPretty === false ? undefined : 2;
  const rows = dataset.records.map((r) => buildRecordObject(r, dataset, valueMode));

  if (options.includeMetadata || options.jsonStructure === 'structured') {
    const payload = {
      sourceUrl: dataset.metadata.sourceUrl,
      domain: dataset.metadata.domain,
      extractedAt: dataset.metadata.extractedAt,
      exportedAt: dataset.metadata.exportedAt,
      rowCount: dataset.metadata.rowCount,
      fields: dataset.metadata.fields,
      records: rows
    };
    return JSON.stringify(payload, null, space);
  }

  return JSON.stringify(rows, null, space);
}

/**
 * Serializes multiple tables into a single structured JSON document.
 */
export function exportMultiTableToJson(
  tables: ExportTableInput[],
  options: ExtendedExportOptions
): string {
  const valueMode = options.valueMode ?? 'cleaned';
  const space = options.jsonPretty === false ? undefined : 2;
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

  const payload = {
    sourceUrl: options.sourceUrl ?? datasets[0]?.metadata.sourceUrl ?? '',
    exportedAt: new Date().toISOString(),
    tableCount: datasets.length,
    tables: datasets.map((ds) => ({
      name: ds.name,
      fields: ds.metadata.fields,
      rowCount: ds.records.length,
      records: ds.records.map((r) => buildRecordObject(r, ds, valueMode))
    }))
  };

  return JSON.stringify(payload, null, space);
}

function renderHtmlTableSection(
  dataset: PreparedExportDataset,
  options: ExtendedExportOptions
): string {
  const valueMode = options.valueMode ?? 'cleaned';
  const headerHtml =
    options.includeHeaders !== false
      ? `<thead><tr>${dataset.columns
          .map((c) => `<th>${escapeHtml(c.name)}</th>`)
          .join('')}</tr></thead>`
      : '';

  const bodyRows = dataset.records
    .map((rec) => {
      const cells = dataset.columns
        .map((col) => {
          const val = readExportCellValue(rec, col.key, valueMode);
          return `<td>${escapeHtml(val === null || val === undefined ? '' : String(val))}</td>`;
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('\n      ');

  return `<section class="nx-table-section">
    <h2>${escapeHtml(dataset.name)} (${dataset.records.length} rows)</h2>
    <div class="nx-table-wrap">
      <table>
        ${headerHtml}
        <tbody>
          ${bodyRows}
        </tbody>
      </table>
    </div>
  </section>`;
}

/**
 * Serializes single or multiple tables to a standalone styled HTML5 document.
 */
export function exportToHtml(
  records: ExtractedRecord[],
  fields: FieldSchema[],
  options: ExtendedExportOptions
): string {
  const dataset = prepareExportDataset(records, fields, options);
  return exportMultiTableToHtml(
    [
      {
        name: dataset.name,
        records: dataset.records,
        fields,
        sourceUrl: dataset.metadata.sourceUrl,
        extractedAt: dataset.metadata.extractedAt
      }
    ],
    options
  );
}

export function exportMultiTableToHtml(
  tables: ExportTableInput[],
  options: ExtendedExportOptions
): string {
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

  const title = options.htmlTitle || datasets[0]?.metadata.name || 'Crawlora Data Export';
  const firstMeta = datasets[0]?.metadata;
  const totalRows = datasets.reduce((sum, ds) => sum + ds.records.length, 0);

  const metaHtml =
    options.includeMetadata !== false && firstMeta
      ? `<div class="nx-meta">
      ${firstMeta.sourceUrl ? `<span><strong>Source:</strong> ${escapeHtml(firstMeta.sourceUrl)}</span>` : ''}
      ${firstMeta.extractedAt ? `<span><strong>Extracted:</strong> ${escapeHtml(firstMeta.extractedAt)}</span>` : ''}
      <span><strong>Exported:</strong> ${escapeHtml(firstMeta.exportedAt)}</span>
      <span><strong>Total Rows:</strong> ${totalRows}</span>
    </div>`
      : '';

  const sections = datasets.map((ds) => renderHtmlTableSection(ds, options)).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: light; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
    body { margin: 0; padding: 24px; background: #f8fafc; color: #0f172a; line-height: 1.5; }
    .nx-container { max-width: 1200px; margin: 0 auto; }
    h1 { font-size: 1.375rem; margin: 0 0 8px; font-weight: 650; }
    h2 { font-size: 1rem; margin: 20px 0 8px; color: #334155; }
    .nx-meta { display: flex; flex-wrap: wrap; gap: 16px; font-size: 0.85rem; color: #475569; margin-bottom: 20px; padding: 12px 16px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; }
    .nx-table-wrap { overflow-x: auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }
    table { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
    thead th { background: #1e293b; color: #f8fafc; text-align: left; padding: 10px 12px; font-weight: 600; white-space: nowrap; }
    tbody td { padding: 9px 12px; border-top: 1px solid #e2e8f0; vertical-align: top; }
    tbody tr:nth-child(even) { background: #f8fafc; }
  </style>
</head>
<body>
  <div class="nx-container">
    <h1>${escapeHtml(title)}</h1>
    ${metaHtml}
    ${sections}
  </div>
</body>
</html>`;
}

/**
 * Serializes records to well-formed UTF-8 XML with sanitized tag names and entity escaping.
 */
export function exportToXml(
  records: ExtractedRecord[],
  fields: FieldSchema[],
  options: ExtendedExportOptions
): string {
  const dataset = prepareExportDataset(records, fields, options);
  return exportMultiTableToXml(
    [
      {
        name: dataset.name,
        records: dataset.records,
        fields,
        sourceUrl: dataset.metadata.sourceUrl,
        extractedAt: dataset.metadata.extractedAt
      }
    ],
    options
  );
}

export function exportMultiTableToXml(
  tables: ExportTableInput[],
  options: ExtendedExportOptions
): string {
  const valueMode = options.valueMode ?? 'cleaned';
  const rootTag = sanitizeXmlTagName(options.xmlRootElement || 'records', 'records');
  const rowTag = sanitizeXmlTagName(options.xmlRowElement || 'record', 'record');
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

  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>', `<${rootTag}>`];

  if (options.includeMetadata && datasets[0]) {
    const meta = datasets[0].metadata;
    lines.push('  <metadata>');
    if (meta.sourceUrl) {
      lines.push(`    <sourceUrl>${escapeXml(meta.sourceUrl)}</sourceUrl>`);
    }
    if (meta.extractedAt) {
      lines.push(`    <extractedAt>${escapeXml(meta.extractedAt)}</extractedAt>`);
    }
    lines.push(`    <exportedAt>${escapeXml(meta.exportedAt)}</exportedAt>`);
    lines.push(`    <tableCount>${datasets.length}</tableCount>`);
    lines.push('  </metadata>');
  }

  const multiTable = datasets.length > 1;
  for (const ds of datasets) {
    const indent = multiTable ? '    ' : '  ';
    if (multiTable) {
      lines.push(`  <table name="${escapeXml(ds.name)}" rowCount="${ds.records.length}">`);
    }
    for (const record of ds.records) {
      lines.push(`${indent}<${rowTag}>`);
      for (const col of ds.columns) {
        const tag = sanitizeXmlTagName(col.key, 'field');
        const val = readExportCellValue(record, col.key, valueMode);
        const text = val === null || val === undefined ? '' : String(val);
        lines.push(`${indent}  <${tag}>${escapeXml(text)}</${tag}>`);
      }
      lines.push(`${indent}</${rowTag}>`);
    }
    if (multiTable) {
      lines.push('  </table>');
    }
  }

  lines.push(`</${rootTag}>`);
  return lines.join('\n');
}

function renderMarkdownTable(
  dataset: PreparedExportDataset,
  options: ExtendedExportOptions
): string {
  const valueMode = options.valueMode ?? 'cleaned';
  const lines: string[] = [];

  if (dataset.columns.length === 0) {
    return '_No columns selected._';
  }

  if (options.includeHeaders !== false) {
    lines.push(
      `| ${dataset.columns.map((c) => escapeMarkdownCell(c.name)).join(' | ')} |`
    );
    lines.push(`| ${dataset.columns.map(() => '---').join(' | ')} |`);
  }

  for (const record of dataset.records) {
    const cells = dataset.columns.map((col) =>
      escapeMarkdownCell(readExportCellValue(record, col.key, valueMode))
    );
    lines.push(`| ${cells.join(' | ')} |`);
  }

  return lines.join('\n');
}

/**
 * Serializes records to clean GitHub-Flavored Markdown tables with escaped pipes.
 */
export function exportToMarkdown(
  records: ExtractedRecord[],
  fields: FieldSchema[],
  options: ExtendedExportOptions
): string {
  const dataset = prepareExportDataset(records, fields, options);
  return exportMultiTableToMarkdown(
    [
      {
        name: dataset.name,
        records: dataset.records,
        fields,
        sourceUrl: dataset.metadata.sourceUrl,
        extractedAt: dataset.metadata.extractedAt
      }
    ],
    options
  );
}

export function exportMultiTableToMarkdown(
  tables: ExportTableInput[],
  options: ExtendedExportOptions
): string {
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

  const sections: string[] = [];
  const firstMeta = datasets[0]?.metadata;

  if (options.includeMetadata !== false && firstMeta) {
    const metaLines: string[] = [`# ${firstMeta.name}`];
    if (firstMeta.sourceUrl) {
      metaLines.push(`- **Source URL:** ${firstMeta.sourceUrl}`);
    }
    if (firstMeta.extractedAt) {
      metaLines.push(`- **Extracted At:** ${firstMeta.extractedAt}`);
    }
    metaLines.push(`- **Exported At:** ${firstMeta.exportedAt}`);
    metaLines.push(
      `- **Total Records:** ${datasets.reduce((sum, ds) => sum + ds.records.length, 0)}`
    );
    sections.push(metaLines.join('\n'));
  }

  for (const ds of datasets) {
    const prefix = datasets.length > 1 ? `## ${ds.name}\n\n` : '';
    sections.push(`${prefix}${renderMarkdownTable(ds, options)}`);
  }

  return sections.join('\n\n');
}
