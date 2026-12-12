import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Eye,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  Square,
  Trash2
} from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { Card } from '@/ui/components/Card';
import { ResizableSimpleTable } from '@/ui/components/ResizableSimpleTable';
import type {
  DetectedTable,
  ExtractionConfig,
  ExtractionProgress,
  FieldDataType,
  FieldExtractAttribute,
  FieldSchema,
  PaginationMode
} from '@/types';

export interface ExtractionViewProps {
  config: ExtractionConfig;
  progress: ExtractionProgress | null;
  advancedMode: boolean;
  selectedTable: DetectedTable | null;
  partialRecordCount: number;
  onChangeConfig: (next: ExtractionConfig) => void;
  onStartExtraction: () => void;
  onPauseExtraction: () => void;
  onResumeExtraction: () => void;
  onStopExtraction: () => void;
  onStopNextPage?: () => void;
  onPreviewSampleRecords: () => void;
  onViewCollectedData: () => void;
}

const PAGINATION_MODES: { value: PaginationMode; label: string }[] = [
  { value: 'none', label: 'None (Current Page Only)' },
  { value: 'infinite-scroll', label: 'Auto-Scroll (Infinite Viewport)' },
  { value: 'inner-scroll', label: 'Auto-Scroll (Inner Container)' },
  { value: 'next-button', label: 'Next Button Click' },
  { value: 'numbered-links', label: 'Numbered Page Links' },
  { value: 'load-more', label: 'Load More Button' },
  { value: 'url-pattern', label: 'Custom URL Pattern (?page={n})' }
];

const FIELD_TYPES: FieldDataType[] = [
  'text',
  'number',
  'currency',
  'date',
  'url',
  'image',
  'email',
  'phone',
  'rating',
  'boolean',
  'html'
];

const EXTRACT_ATTRS: FieldExtractAttribute[] = [
  'text',
  'innerText',
  'href',
  'src',
  'alt',
  'title',
  'value',
  'data',
  'outerHTML'
];

export const ExtractionView: React.FC<ExtractionViewProps> = ({
  config,
  progress,
  advancedMode,
  selectedTable,
  partialRecordCount,
  onChangeConfig,
  onStartExtraction,
  onPauseExtraction,
  onResumeExtraction,
  onStopExtraction,
  onStopNextPage,
  onPreviewSampleRecords,
  onViewCollectedData
}) => {
  const [showSamplePreview, setShowSamplePreview] = useState(false);
  const [filterExpressions, setFilterExpressions] = useState<Record<string, string>>({});

  const isRunning = progress?.status === 'running';
  const isPaused = progress?.status === 'paused';
  const isActive = isRunning || isPaused;

  const updateField = (id: string, patch: Partial<FieldSchema>) => {
    onChangeConfig({
      ...config,
      fields: config.fields.map((f) => (f.id === id ? { ...f, ...patch } : f))
    });
  };

  const moveField = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= config.fields.length) return;
    const next = [...config.fields];
    const currentItem = next[index];
    const swapItem = next[target];
    if (!currentItem || !swapItem) return;
    next[index] = swapItem;
    next[target] = currentItem;
    onChangeConfig({ ...config, fields: next });
  };

  const removeField = (id: string) => {
    onChangeConfig({
      ...config,
      fields: config.fields.filter((f) => f.id !== id)
    });
  };

  const addCustomField = () => {
    const idx = config.fields.length + 1;
    const newField: FieldSchema = {
      id: `custom-field-${Date.now()}`,
      name: `Field ${idx}`,
      key: `field_${idx}`,
      selector: 'td, span, p',
      attribute: 'text',
      dataType: 'text',
      sampleValues: [],
      confidence: 0.75,
      nullable: true,
      enabled: true
    };
    onChangeConfig({
      ...config,
      fields: [...config.fields, newField]
    });
  };

  const sampleRows = selectedTable?.previewRows.slice(0, 5) ?? [];

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Extraction Configuration &amp; Runner
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Configure fields, pagination strategy, and safety limits before running
          </p>
        </div>

        <Badge
          tone={
            isRunning
              ? 'indigo'
              : isPaused
                ? 'amber'
                : progress?.status === 'completed'
                  ? 'emerald'
                  : progress?.status === 'error'
                    ? 'rose'
                    : 'neutral'
          }
        >
          {progress?.status ? progress.status.toUpperCase() : 'READY'}
        </Badge>
      </div>

      {/* Error Recovery Banner */}
      {progress?.status === 'error' && progress.error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <div className="flex-1">
              <p className="font-semibold">Extraction interrupted: {progress.error}</p>
              <p className="mt-0.5 opacity-90">
                {partialRecordCount > 0
                  ? `${partialRecordCount} partial records collected before the error were preserved.`
                  : 'Adjust selectors or delay and try again.'}
              </p>
              {partialRecordCount > 0 && (
                <div className="mt-2 flex gap-2">
                  <Button variant="outline" size="xs" onClick={onViewCollectedData}>
                    Open Preserved Records
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Live Execution HUD */}
      {progress && progress.status !== 'idle' && (
        <Card
          title="Live Execution HUD"
          actions={
            <span className="font-mono text-[11px] tabular-nums text-slate-500">
              {(progress.elapsedMs / 1000).toFixed(1)}s
            </span>
          }
        >
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-950">
                <p className="text-[10px] uppercase text-slate-500">Page</p>
                <p className="text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {progress.currentPage} / {progress.maxPages}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-950">
                <p className="text-[10px] uppercase text-slate-500">Collected</p>
                <p className="text-sm font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                  {progress.recordsExtracted}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-950">
                <p className="text-[10px] uppercase text-slate-500">Unique / Dupes</p>
                <p className="text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {progress.uniqueRecords} / {progress.duplicatesSkipped}
                </p>
              </div>
            </div>

            <div className="space-y-1 text-xs">
              <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                <span className="truncate">{progress.currentAction}</span>
                {isActive &&
                  typeof progress.estimatedRemainingMs === 'number' &&
                  progress.estimatedRemainingMs > 0 && (
                    <span className="shrink-0 tabular-nums text-slate-500">
                      ~{Math.ceil(progress.estimatedRemainingMs / 1000)}s left
                    </span>
                  )}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-indigo-600 transition-all dark:bg-indigo-500"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((progress.currentPage / Math.max(1, progress.maxPages)) * 100)
                    )}%`
                  }}
                />
              </div>
            </div>

            {isActive && (
              <div className="flex flex-wrap items-center gap-2">
                {isRunning ? (
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={onPauseExtraction}
                    className="flex-1"
                    helpTitle="Pause Scraping"
                    helpText="Temporarily pauses scrolling and pagination so you can inspect data or resume anytime."
                  >
                    <Pause className="h-3.5 w-3.5" />
                    <span>Pause</span>
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="xs"
                    onClick={onResumeExtraction}
                    className="flex-1"
                    helpTitle="Resume Scraping"
                    helpText="Continues collecting pages and records right from where extraction paused."
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Resume</span>
                  </Button>
                )}
                {config.pagination.mode !== 'none' && (
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={onStopNextPage ?? onStopExtraction}
                    className="flex-1 border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
                    title="Finish current page and stop before extracting next pages"
                    helpTitle="Stop Next Page"
                    helpText="Finishes the current page cleanly and stops loading any next pages, preserving all collected rows."
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    <span>Stop Next Page</span>
                  </Button>
                )}
                <Button
                  variant="danger"
                  size="xs"
                  onClick={onStopExtraction}
                  className="flex-1"
                  helpTitle="Stop Immediately"
                  helpText="Stops extraction right away and saves every record collected so far."
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Stop</span>
                </Button>
              </div>
            )}

            {!isActive && progress.recordsExtracted > 0 && (
              <Button variant="primary" size="xs" onClick={onViewCollectedData} className="w-full">
                <Eye className="h-3.5 w-3.5" />
                <span>Inspect {progress.recordsExtracted} Extracted Records</span>
              </Button>
            )}
          </div>
        </Card>
      )}

      {/* Source & Data Structure */}
      <Card title="Source & Data Structure">
        <div className="space-y-2.5 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
              Session Name
            </label>
            <input
              type="text"
              value={config.name}
              onChange={(e) => onChangeConfig({ ...config, name: e.target.value })}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                Container Selector
              </label>
              <input
                type="text"
                value={config.containerSelector}
                onChange={(e) => onChangeConfig({ ...config, containerSelector: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                Item / Row Selector
              </label>
              <input
                type="text"
                value={config.rowSelector}
                onChange={(e) => onChangeConfig({ ...config, rowSelector: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>
        </div>
      </Card>

      {/* Field Schema Editor */}
      <Card
        title={`Field Schema (${config.fields.length})`}
        actions={
          <Button variant="ghost" size="xs" onClick={addCustomField}>
            <Plus className="h-3.5 w-3.5" />
            <span>Add Field</span>
          </Button>
        }
      >
        {config.fields.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No fields configured yet. Select a table, run Find Data, pick an element, or click &ldquo;Add Field&rdquo;.
          </p>
        ) : (
          <div className="space-y-2">
            {config.fields.map((field, idx) => (
              <div
                key={field.id}
                className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={field.enabled}
                      onChange={(e) => updateField(field.id, { enabled: e.target.checked })}
                      title="Include column"
                      className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                    />
                    <input
                      type="text"
                      value={field.name}
                      onChange={(e) =>
                        updateField(field.id, {
                          name: e.target.value,
                          key: e.target.value
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/g, '_')
                            .replace(/^_|_$/g, '') || field.key
                        })
                      }
                      aria-label={`Field name ${idx + 1}`}
                      className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>

                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => moveField(idx, -1)}
                      disabled={idx === 0}
                      className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-800"
                      title="Move up"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveField(idx, 1)}
                      disabled={idx === config.fields.length - 1}
                      className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-800"
                      title="Move down"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeField(field.id)}
                      className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950"
                      title="Remove field"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  <select
                    value={field.dataType}
                    onChange={(e) =>
                      updateField(field.id, { dataType: e.target.value as FieldDataType })
                    }
                    className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-900"
                  >
                    {FIELD_TYPES.map((t) => (
                      <option key={t} value={t}>
                        Type: {t}
                      </option>
                    ))}
                  </select>

                  <select
                    value={field.attribute}
                    onChange={(e) =>
                      updateField(field.id, { attribute: e.target.value as FieldExtractAttribute })
                    }
                    className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-900"
                  >
                    {EXTRACT_ATTRS.map((a) => (
                      <option key={a} value={a}>
                        Attr: {a}
                      </option>
                    ))}
                  </select>

                  <label className="flex items-center gap-1.5 px-1 text-[11px] text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={!field.nullable}
                      onChange={(e) => updateField(field.id, { nullable: !e.target.checked })}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                    />
                    <span>Required</span>
                  </label>
                </div>

                {advancedMode && (
                  <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <input
                      type="text"
                      value={field.selector}
                      onChange={(e) => updateField(field.id, { selector: e.target.value })}
                      placeholder="CSS / XPath selector (relative to row)"
                      className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
                    />
                    <input
                      type="text"
                      value={filterExpressions[field.id] ?? ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFilterExpressions((prev) => ({ ...prev, [field.id]: val }));
                        updateField(field.id, {
                          cleaningRules: val
                            ? [
                                {
                                  id: `filter-${field.id}`,
                                  type: 'regex-replace',
                                  enabled: true,
                                  targetFields: [field.key],
                                  params: { pattern: val, replacement: '' }
                                }
                              ]
                            : []
                        });
                      }}
                      placeholder="Filter / strip regex expression (optional)"
                      className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Navigation & Safety Limits */}
      <Card title="Navigation & Safety Limits">
        <div className="space-y-2.5 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
              Pagination / Scroll Mode
            </label>
            <select
              value={config.pagination.mode}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  pagination: { ...config.pagination, mode: e.target.value as PaginationMode }
                })
              }
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
            >
              {PAGINATION_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          {(config.pagination.mode === 'next-button' ||
            config.pagination.mode === 'load-more' ||
            config.pagination.mode === 'numbered-links') && (
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                Pagination Control Selector
              </label>
              <input
                type="text"
                value={config.pagination.selector ?? ''}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    pagination: { ...config.pagination, selector: e.target.value }
                  })
                }
                placeholder='e.g. a[rel="next"], .load-more-btn'
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          )}

          {config.pagination.mode === 'inner-scroll' && (
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                Scrollable Container Selector
              </label>
              <input
                type="text"
                value={config.pagination.scrollContainerSelector ?? ''}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    pagination: {
                      ...config.pagination,
                      scrollContainerSelector: e.target.value
                    }
                  })
                }
                placeholder="e.g. .feed-scroll-container"
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          )}

          {config.pagination.mode === 'url-pattern' && (
            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                URL Pattern
              </label>
              <input
                type="text"
                value={config.pagination.urlPattern ?? ''}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    pagination: { ...config.pagination, urlPattern: e.target.value }
                  })
                }
                placeholder="https://example.com/list?page={n}"
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Max Pages
              </label>
              <input
                type="number"
                min={1}
                max={500}
                value={config.pagination.maxPages}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    pagination: {
                      ...config.pagination,
                      maxPages: Math.max(1, Number(e.target.value) || 1)
                    }
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Max Records
              </label>
              <input
                type="number"
                min={1}
                max={100000}
                value={config.maxRecords ?? 1000}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    maxRecords: Math.max(1, Number(e.target.value) || 1000)
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Max Duration (s)
              </label>
              <input
                type="number"
                min={5}
                max={3600}
                value={Math.round(config.timeoutMs / 1000)}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    timeoutMs: Math.max(5, Number(e.target.value) || 30) * 1000
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between pt-1">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Duplicate Detection &amp; Auto-Stop on Repeated Batches
            </span>
            <input
              type="checkbox"
              checked={config.deduplicateRows}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  deduplicateRows: e.target.checked,
                  pagination: {
                    ...config.pagination,
                    stopOnDuplicateBatch: e.target.checked
                  }
                })
              }
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
          </label>
        </div>
      </Card>

      {/* Pre-flight Sample Preview + Run */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="md"
          onClick={() => {
            setShowSamplePreview(!showSamplePreview);
            onPreviewSampleRecords();
          }}
          className="flex-1"
          helpTitle="Preview Sample Rows"
          helpText="Displays the first few extracted rows below so you can verify columns before scraping multiple pages."
        >
          <Eye className="h-4 w-4" />
          <span>Preview Sample Records</span>
        </Button>

        {isActive ? (
          <div className="flex flex-1 flex-wrap items-center gap-2">
            {config.pagination.mode !== 'none' && (
              <Button
                variant="outline"
                size="md"
                onClick={onStopNextPage ?? onStopExtraction}
                className="flex-1 border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
                helpTitle="Stop Next Page"
                helpText="Stops advancing to subsequent pages and keeps all records already extracted."
              >
                <SkipForward className="h-4 w-4" />
                <span>Stop Next Page</span>
              </Button>
            )}
            <Button
              variant="danger"
              size="md"
              onClick={onStopExtraction}
              className="flex-1"
              helpTitle="Stop Extraction"
              helpText="Halts extraction immediately while saving all records captured so far."
            >
              <Square className="h-4 w-4" />
              <span>Stop Extraction</span>
            </Button>
          </div>
        ) : (
          <Button
            variant="primary"
            size="md"
            onClick={onStartExtraction}
            disabled={config.fields.filter((f) => f.enabled).length === 0}
            className="flex-1"
            helpTitle="Start Extraction"
            helpText="Runs extraction across pages using the field mappings and pagination settings configured above."
          >
            <Play className="h-4 w-4" />
            <span>Start Extraction</span>
          </Button>
        )}
      </div>

      {showSamplePreview && (
        <Card title="Sample Records Preview (Pre-Flight)">
          {sampleRows.length === 0 ? (
            <p className="text-xs text-slate-500">
              Sample rows appear once a detected table or single-page scan preview is loaded.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <ResizableSimpleTable
                fields={config.fields.filter((f) => f.enabled)}
                rows={sampleRows}
                resetToken={config.id}
              />
            </div>
          )}
        </Card>
      )}
    </div>
  );
};
