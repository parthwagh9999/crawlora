import React, { useEffect, useMemo, useState } from 'react';
import { Check, Download, FileSpreadsheet } from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { Card } from '@/ui/components/Card';
import { EmptyState } from '@/ui/components/EmptyState';
import type {
  DetectedTable,
  ExportFormat,
  ExportOptions,
  ExtractedRecord,
  FieldSchema
} from '@/types';
import {
  buildExportPreviewText,
  resolveFilenamePattern,
  triggerDownload,
  triggerMultiTableDownload
} from '@/ui/services/bridge';

export interface ExportsViewProps {
  records: ExtractedRecord[];
  fields: FieldSchema[];
  tables: DetectedTable[];
  domain: string;
  defaultFormat: ExportFormat;
  defaultFilenamePattern: string;
  defaultIncludeBom: boolean;
}

const FORMAT_OPTIONS: { format: ExportFormat; label: string; desc: string }[] = [
  { format: 'csv', label: 'CSV', desc: 'RFC 4180 comma-separated' },
  { format: 'xlsx', label: 'XLSX', desc: 'Native Excel workbook' },
  { format: 'json', label: 'JSON', desc: 'Structured JSON array' },
  { format: 'tsv', label: 'TSV', desc: 'Tab-delimited text' },
  { format: 'txt', label: 'TXT', desc: 'Custom-delimited plain text' },
  { format: 'html', label: 'HTML', desc: 'Standalone styled table' },
  { format: 'xml', label: 'XML', desc: 'Well-formed XML document' },
  { format: 'md', label: 'Markdown', desc: 'GFM Markdown table' }
];

type ExportScope = 'all' | 'selected' | 'table' | 'all-tables-workbook' | 'all-tables-sheets';

export const ExportsView: React.FC<ExportsViewProps> = ({
  records,
  fields,
  tables,
  domain,
  defaultFormat,
  defaultFilenamePattern,
  defaultIncludeBom
}) => {
  const [format, setFormat] = useState<ExportFormat>(defaultFormat);
  const [scope, setScope] = useState<ExportScope>('all');
  const [selectedTableId, setSelectedTableId] = useState<string>(tables[0]?.id ?? '');
  const [selectedCols, setSelectedCols] = useState<string[]>(() =>
    fields.filter((f) => f.enabled).map((f) => f.key)
  );
  const [delimiter, setDelimiter] = useState(',');
  const [filenamePattern, setFilenamePattern] = useState(defaultFilenamePattern);
  const [includeHeaders, setIncludeHeaders] = useState(true);
  const [includeSourceUrl, setIncludeSourceUrl] = useState(false);
  const [includeTimestamps, setIncludeTimestamps] = useState(false);
  const [includeMetadata, setIncludeMetadata] = useState(false);
  const [bomForUtf8, setBomForUtf8] = useState(defaultIncludeBom);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    setSelectedCols(fields.filter((f) => f.enabled).map((f) => f.key));
  }, [fields]);

  useEffect(() => {
    if (tables.length > 0 && !tables.some((t) => t.id === selectedTableId)) {
      setSelectedTableId(tables[0]?.id ?? '');
    }
  }, [tables, selectedTableId]);

  const effectiveColumns = useMemo(() => {
    if (selectedCols.length > 0) return selectedCols;
    return fields.filter((f) => f.enabled).map((f) => f.key);
  }, [selectedCols, fields]);

  const scopedData = useMemo((): { rows: ExtractedRecord[]; schema: FieldSchema[] } => {
    if (scope === 'table' && selectedTableId) {
      const tbl = tables.find((t) => t.id === selectedTableId);
      if (tbl) {
        const rows: ExtractedRecord[] = tbl.previewRows.map((r, i) => ({
          id: `${tbl.id}-r-${i}`,
          rowIndex: i,
          pageIndex: 0,
          sourceUrl: '',
          extractedAt: Date.now(),
          values: { ...r }
        }));
        return { rows, schema: tbl.fields };
      }
    }
    if (scope === 'selected') {
      return { rows: records.slice(0, 100), schema: fields };
    }
    if (
      (scope === 'all-tables-workbook' || scope === 'all-tables-sheets') &&
      records.length === 0 &&
      tables.length > 0
    ) {
      const first = tables[0]!;
      const rows: ExtractedRecord[] = tables.flatMap((tbl, tIdx) =>
        tbl.previewRows.map((r, rIdx) => ({
          id: `${tbl.id}-${tIdx}-${rIdx}`,
          rowIndex: rIdx,
          pageIndex: tIdx,
          sourceUrl: '',
          extractedAt: Date.now(),
          values: { ...r }
        }))
      );
      return { rows, schema: first.fields };
    }
    return { rows: records, schema: fields };
  }, [scope, selectedTableId, tables, records, fields]);

  const resolvedFilename = resolveFilenamePattern(filenamePattern, domain, format);

  const exportOptions: ExportOptions = {
    format,
    filename: resolvedFilename,
    includeHeaders,
    selectedFields: effectiveColumns,
    delimiter: delimiter === '\\t' ? '\t' : delimiter,
    jsonPretty: true,
    xlsxSheetName: scope === 'all-tables-sheets' ? 'Tables_Sheets' : 'Extracted_Data',
    xlsxAutoFilter: true,
    xlsxFreezeHeader: true,
    includeMetadata,
    bomForUtf8
  };

  const livePreview = useMemo(() => {
    if (scopedData.rows.length === 0) return '';
    return buildExportPreviewText(scopedData.rows, scopedData.schema, exportOptions, {
      includeSourceUrl,
      includeTimestamps,
      domain
    });
  }, [scopedData, exportOptions, includeSourceUrl, includeTimestamps, domain]);

  const handleToggleCol = (key: string) => {
    setSelectedCols((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleDownload = async () => {
    setIsExporting(true);
    setExportStatus(null);
    try {
      const isMultiTable =
        (scope === 'all-tables-workbook' || scope === 'all-tables-sheets') && tables.length > 0;
      const multiTableOptions: ExportOptions = {
        ...exportOptions,
        selectedFields: undefined
      };
      const result = isMultiTable
        ? await triggerMultiTableDownload(
            tables.map((t) => ({
              name: t.label,
              fields: t.fields,
              records: t.previewRows.map((r, i) => ({
                id: `${t.id}-${i}`,
                rowIndex: i,
                pageIndex: 0,
                sourceUrl: '',
                extractedAt: Date.now(),
                values: { ...r }
              }))
            })),
            multiTableOptions,
            scope === 'all-tables-workbook' ? 'single-workbook' : 'separate-files',
            { includeSourceUrl, includeTimestamps, domain }
          )
        : await triggerDownload(scopedData.rows, scopedData.schema, exportOptions, {
            includeSourceUrl,
            includeTimestamps,
            domain
          });

      if (result.success) {
        setExportStatus(
          `Downloaded ${result.filename} (${result.rowCount} rows · ${(result.byteSize / 1024).toFixed(1)} KB)`
        );
      } else {
        setExportStatus(result.error ?? 'Export failed.');
      }
    } catch (err) {
      setExportStatus(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  if (records.length === 0 && tables.length === 0) {
    return (
      <EmptyState
        icon={<FileSpreadsheet className="h-5 w-5" />}
        title="Nothing to export yet"
        description="Run an extraction or inspect a table first, then choose from CSV, XLSX, JSON, TSV, TXT, HTML, XML, or Markdown."
      />
    );
  }

  return (
    <div className="space-y-3.5">
      <div>
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Multi-Format Local Export
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          8 formats generated locally in-browser with live preview
        </p>
      </div>

      {/* Format Picker */}
      <Card title="Export Format">
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {FORMAT_OPTIONS.map((opt) => {
            const active = format === opt.format;
            return (
              <button
                key={opt.format}
                type="button"
                onClick={() => setFormat(opt.format)}
                className={`rounded-lg border p-2 text-left transition ${
                  active
                    ? 'border-indigo-500 bg-indigo-50/80 dark:border-indigo-500 dark:bg-indigo-950/50'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {opt.label}
                  </span>
                  {active && <Check className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />}
                </div>
                <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">{opt.desc}</p>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Scope & Columns */}
      <Card title="Scope & Options">
        <div className="space-y-2.5 text-xs">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                Export Scope
              </label>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as ExportScope)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="all">All Records ({records.length})</option>
                <option value="selected">Selected Records (First 100)</option>
                <option value="table" disabled={tables.length === 0}>
                  Individual Table
                </option>
                <option value="all-tables-workbook" disabled={tables.length === 0}>
                  All Tables in 1 Workbook
                </option>
                <option value="all-tables-sheets" disabled={tables.length === 0}>
                  All Tables (Separate Sheets)
                </option>
              </select>
            </div>

            {scope === 'table' && tables.length > 0 && (
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                  Target Table
                </label>
                <select
                  value={selectedTableId}
                  onChange={(e) => setSelectedTableId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                >
                  {tables.map((t, i) => (
                    <option key={t.id} value={t.id}>
                      TABLE {String(i + 1).padStart(2, '0')} · {t.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                Filename Pattern
              </label>
              <input
                type="text"
                value={filenamePattern}
                onChange={(e) => setFilenamePattern(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            {(format === 'csv' || format === 'txt') && (
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                  Delimiter
                </label>
                <select
                  value={delimiter}
                  onChange={(e) => setDelimiter(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value=",">Comma (,)</option>
                  <option value=";">Semicolon (;)</option>
                  <option value="|">Pipe (|)</option>
                  <option value="\t">Tab (\t)</option>
                </select>
              </div>
            )}
          </div>

          {scopedData.schema.length > 0 && (
            <div>
              <p className="mb-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Columns Included
              </p>
              <div className="flex flex-wrap gap-1.5">
                {scopedData.schema.map((f) => {
                  const checked = effectiveColumns.includes(f.key);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => handleToggleCol(f.key)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                        checked
                          ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-200'
                          : 'border-slate-200 text-slate-400 dark:border-slate-800'
                      }`}
                    >
                      {f.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 pt-1">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={includeHeaders}
                onChange={(e) => setIncludeHeaders(e.target.checked)}
                className="h-3.5 w-3.5 rounded text-indigo-600"
              />
              <span>Include Headers</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={includeSourceUrl}
                onChange={(e) => setIncludeSourceUrl(e.target.checked)}
                className="h-3.5 w-3.5 rounded text-indigo-600"
              />
              <span>Include Source URL</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={includeTimestamps}
                onChange={(e) => setIncludeTimestamps(e.target.checked)}
                className="h-3.5 w-3.5 rounded text-indigo-600"
              />
              <span>Include Timestamps</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={includeMetadata}
                onChange={(e) => setIncludeMetadata(e.target.checked)}
                className="h-3.5 w-3.5 rounded text-indigo-600"
              />
              <span>Include Metadata</span>
            </label>
            {format === 'csv' && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={bomForUtf8}
                  onChange={(e) => setBomForUtf8(e.target.checked)}
                  className="h-3.5 w-3.5 rounded text-indigo-600"
                />
                <span>UTF-8 BOM (Excel)</span>
              </label>
            )}
          </div>
        </div>
      </Card>

      {/* Live Export Preview */}
      <Card
        title="Live Export Preview"
        actions={<Badge tone="neutral">{resolvedFilename}</Badge>}
      >
        <pre className="max-h-44 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px] leading-relaxed text-slate-700 nx-scrollbar dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
          {livePreview || 'No rows available for preview.'}
        </pre>
      </Card>

      {exportStatus && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          {exportStatus}
        </div>
      )}

      <Button
        variant="primary"
        size="md"
        onClick={handleDownload}
        loading={isExporting}
        disabled={scopedData.rows.length === 0}
        className="w-full"
      >
        <Download className="h-4 w-4" />
        <span>
          Download {format.toUpperCase()} ({scopedData.rows.length} rows)
        </span>
      </Button>
    </div>
  );
};
