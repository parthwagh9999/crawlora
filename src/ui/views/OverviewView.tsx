import React from 'react';
import {
  Activity,
  AlertTriangle,
  Crosshair,
  Globe,
  Layers,
  Play,
  RefreshCw,
  Search,
  Table2,
  Workflow
} from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { Card } from '@/ui/components/Card';
import { ResizableSimpleTable } from '@/ui/components/ResizableSimpleTable';
import type {
  ActiveTabInfo,
  DetectedTable,
  PageInspectionResult,
  WorkflowDefinition
} from '@/types';
import type { SidePanelViewId } from '@/ui/types/navigation';
import { buildSiteRecognitionSummary, getTableConfidenceLabel } from '@/ui/utils/page-analysis';

export interface OverviewViewProps {
  activeTab: ActiveTabInfo | null;
  inspection: PageInspectionResult | null;
  isInspecting: boolean;
  inspectionError: string | null;
  matchedWorkflow: WorkflowDefinition | null;
  advancedMode: boolean;
  onAutoDetect: () => void;
  onFindTables: () => void;
  onSelectElements: () => void;
  onStartScraping: () => void;
  onExtractDetectedTable?: (table: DetectedTable) => void;
  onPopOutViewer?: (table?: DetectedTable) => void;
  onNavigate: (view: SidePanelViewId) => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  activeTab,
  inspection,
  isInspecting,
  inspectionError,
  matchedWorkflow,
  advancedMode,
  onAutoDetect,
  onFindTables,
  onSelectElements,
  onStartScraping,
  onExtractDetectedTable,
  onPopOutViewer,
  onNavigate
}) => {
  const summary = buildSiteRecognitionSummary(inspection, matchedWorkflow);
  const canScrape = Boolean(
    inspection && (inspection.tables.length > 0 || matchedWorkflow || inspection.structuredData.length > 0)
  );

  return (
    <div className="space-y-3.5">
      {/* Simple 3-Step Guided Bar */}
      <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-indigo-200/75 bg-gradient-to-r from-indigo-50/80 via-white to-sky-50/80 p-2 text-[11px] dark:border-indigo-900/50 dark:from-indigo-950/35 dark:via-slate-900 dark:to-sky-950/30">
        <button
          type="button"
          onClick={onAutoDetect}
          data-help="Step 1: Scans this page automatically to recognize product cards, tables, and next-page buttons."
          data-help-title="Step 1: Scan Page"
          className={`flex items-center gap-1.5 rounded-xl px-2 py-1.5 text-left transition ${
            !inspection
              ? 'bg-white font-semibold text-indigo-700 shadow-sm ring-1 ring-indigo-200 dark:bg-slate-800 dark:text-indigo-200 dark:ring-indigo-800'
              : 'text-emerald-700 hover:bg-white/80 dark:text-emerald-300 dark:hover:bg-slate-800/60'
          }`}
        >
          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[10px] font-bold text-white">
            1
          </span>
          <span className="truncate font-medium">Scan Page</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('tables')}
          data-help="Step 2: Review detected tables, resize columns or rows, and add any missing details."
          data-help-title="Step 2: Pick Fields"
          className={`flex items-center gap-1.5 rounded-xl px-2 py-1.5 text-left transition ${
            inspection && inspection.tables.length > 0
              ? 'bg-white font-semibold text-indigo-700 shadow-sm ring-1 ring-indigo-200 dark:bg-slate-800 dark:text-indigo-200 dark:ring-indigo-800'
              : 'text-slate-600 hover:bg-white/80 dark:text-slate-400 dark:hover:bg-slate-800/60'
          }`}
        >
          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-sky-600 text-[10px] font-bold text-white">
            2
          </span>
          <span className="truncate font-medium">Pick Fields</span>
        </button>

        <button
          type="button"
          onClick={() => (onPopOutViewer ? onPopOutViewer() : onNavigate('exports'))}
          data-help="Step 3: View all extracted rows in a clean table, remove noise, and download Excel, CSV, or JSON."
          data-help-title="Step 3: View & Export"
          className="flex items-center gap-1.5 rounded-xl px-2 py-1.5 text-left text-slate-600 transition hover:bg-white/80 dark:text-slate-300 dark:hover:bg-slate-800/60"
        >
          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white">
            3
          </span>
          <span className="truncate font-medium">View &amp; Export</span>
        </button>
      </div>

      {inspectionError && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Page inspection notice</p>
            <p className="mt-0.5 leading-relaxed opacity-90">{inspectionError}</p>
          </div>
        </div>
      )}

      <Card
        title="Active Website"
        actions={
          <div className="flex items-center gap-1.5">
            <Badge tone={summary.recognitionStatus === 'recognized' ? 'emerald' : summary.recognitionStatus === 'structured' ? 'indigo' : 'neutral'}>
              {summary.recognitionStatus === 'recognized'
                ? 'Recognized'
                : summary.recognitionStatus === 'structured'
                  ? 'Structured'
                  : summary.recognitionStatus === 'general'
                    ? 'Inspected'
                    : 'Standby'}
            </Badge>
            <Badge tone="indigo">{summary.categoryLabel}</Badge>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-indigo-200/70 bg-indigo-50 text-indigo-600 dark:border-indigo-800/60 dark:bg-indigo-950/60 dark:text-indigo-300">
                <Globe className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {activeTab?.domain || inspection?.domain || 'No active webpage'}
                </p>
                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {activeTab?.title || inspection?.title || 'Open an HTTP(S) tab to begin'}
                </p>
              </div>
            </div>
            <Button
              variant="ghost"
              size="xs"
              onClick={onAutoDetect}
              loading={isInspecting}
              title="Re-scan active page"
              helpTitle="Re-Scan Active Page"
              helpText="Refreshes page analysis if new content scrolled in or loaded dynamically."
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isInspecting ? 'animate-spin' : ''}`} />
            </Button>
          </div>

          <div className="rounded-lg border border-slate-100 bg-slate-50/80 p-2.5 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
            {summary.explanationSummary}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('tables')}
              className="flex items-center justify-between rounded-xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/75 to-white px-3.5 py-2.5 text-left transition hover:border-indigo-300 hover:shadow-sm dark:border-indigo-900/50 dark:from-indigo-950/35 dark:to-slate-900 dark:hover:border-indigo-700"
            >
              <div>
                <p className="text-[11px] font-medium text-indigo-700/80 dark:text-indigo-300/80">Detected Tables</p>
                <p className="text-lg font-bold tabular-nums text-indigo-950 dark:text-indigo-100">
                  {summary.tablesCount}
                </p>
              </div>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-100 text-indigo-600 dark:bg-indigo-900/70 dark:text-indigo-300">
                <Table2 className="h-4 w-4" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('tables')}
              className="flex items-center justify-between rounded-xl border border-cyan-200/80 bg-gradient-to-br from-cyan-50/75 to-white px-3.5 py-2.5 text-left transition hover:border-cyan-300 hover:shadow-sm dark:border-cyan-900/50 dark:from-cyan-950/35 dark:to-slate-900 dark:hover:border-cyan-700"
            >
              <div>
                <p className="text-[11px] font-medium text-cyan-700/80 dark:text-cyan-300/80">Repeating Patterns</p>
                <p className="text-lg font-bold tabular-nums text-cyan-950 dark:text-cyan-100">
                  {summary.repeatingPatternsCount}
                </p>
              </div>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-100 text-cyan-600 dark:bg-cyan-900/70 dark:text-cyan-300">
                <Layers className="h-4 w-4" />
              </div>
            </button>
          </div>

          <div className="space-y-1.5 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Matched Workflow</span>
              {matchedWorkflow ? (
                <button
                  type="button"
                  onClick={() => onNavigate('workflows')}
                  className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  <Workflow className="h-3.5 w-3.5" />
                  {matchedWorkflow.name}
                </button>
              ) : (
                <span className="text-slate-600 dark:text-slate-300">Generic Inspector</span>
              )}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Multi-Page Support</span>
              <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                {advancedMode
                  ? summary.paginationLabel
                  : inspection?.detectedPagination && inspection.detectedPagination.mode !== 'none'
                    ? 'Multi-page loading supported'
                    : 'Single page'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Suggested Strategy</span>
              <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                {summary.suggestedStrategyLabel}
              </span>
            </div>
          </div>

          {advancedMode && inspection?.diagnostics && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
              DOM Nodes: {inspection.diagnostics.totalDomNodes} · Scan:{' '}
              {inspection.diagnostics.inspectionTimeMs}ms · Frames: {inspection.frameCount}
            </div>
          )}
        </div>
      </Card>

      <Card title="Primary Actions" subtitle="Hover any button for a quick 2-line explanation">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <Button
            variant="primary"
            size="md"
            onClick={onAutoDetect}
            loading={isInspecting}
            className="w-full justify-start"
            helpTitle="Auto Detect Data"
            helpText="Scans the current webpage automatically to find tables, product listings, prices, ratings, and next-page buttons."
          >
            <Search className="h-4 w-4" />
            <span>{isInspecting ? 'SCANNING PAGE...' : 'AUTO DETECT DATA'}</span>
          </Button>

          <Button
            variant="outline"
            size="md"
            onClick={onFindTables}
            className="w-full justify-start"
            helpTitle="Find & Highlight Tables"
            helpText="Outlines every table and repeating card list right on the page and lets you add missing details."
          >
            <Table2 className="h-4 w-4 text-indigo-500" />
            <span>FIND TABLES</span>
          </Button>

          <Button
            variant="outline"
            size="md"
            onClick={onSelectElements}
            className="w-full justify-start"
            helpTitle="Pick Elements with Mouse"
            helpText="Hover over the webpage and click any card or price—Crawlora learns the pattern across all similar items."
          >
            <Crosshair className="h-4 w-4 text-cyan-500" />
            <span>SELECT ELEMENTS</span>
          </Button>

          <Button
            variant="outline"
            size="md"
            onClick={onStartScraping}
            disabled={!canScrape}
            className="w-full justify-start border-emerald-200 bg-emerald-50/60 text-emerald-900 hover:bg-emerald-100/70 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200 dark:hover:bg-emerald-950/50"
            helpTitle="Start Scraping"
            helpText="Begins collecting rows across pages using the detected strategy, with Pause and Stop Next Page controls."
          >
            <Play className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>START SCRAPING</span>
          </Button>
        </div>
      </Card>

      {inspection && (
        <Card
          title="Auto-Detected Data & Fields"
          subtitle={`Scanned at ${new Date(inspection.inspectedAt).toLocaleTimeString()}${
            inspection.layoutType ? ` · Layout: ${inspection.layoutType}` : ''
          }`}
          actions={
            <div className="flex items-center gap-1.5">
              {onPopOutViewer && (
                <Button
                  variant="primary"
                  size="xs"
                  onClick={() => onPopOutViewer()}
                  helpTitle="Pop Out Large Table"
                  helpText="Opens all extracted rows in a spacious spreadsheet popup with analytics, link enrichment, and Excel export."
                >
                  Pop Out Large Table
                </Button>
              )}
              <Button
                variant="ghost"
                size="xs"
                onClick={() => onNavigate('tables')}
                helpTitle="View All Tables"
                helpText="Switch to the Tables tab to compare every detected list, toggle columns, or discover extra fields."
              >
                View All ({inspection.tables.length})
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            {inspection.explanationBullets && inspection.explanationBullets.length > 0 && (
              <ul className="space-y-1 rounded-lg border border-indigo-100 bg-indigo-50/40 p-2.5 text-xs text-slate-700 dark:border-indigo-900/40 dark:bg-indigo-950/20 dark:text-slate-300">
                {inspection.explanationBullets.map((line, idx) => (
                  <li key={idx}>• {line}</li>
                ))}
              </ul>
            )}

            {inspection.fieldCandidates && inspection.fieldCandidates.length > 0 && (
              <div>
                <p className="mb-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Potential Fields Identified
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {inspection.fieldCandidates.map((role) => (
                    <Badge key={role} tone="neutral">
                      {role}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {inspection.tables.length > 0 ? (
              <div className="space-y-2">
                {inspection.tables.slice(0, 4).map((table, idx) => {
                  const firstRow = table.previewRows[0];
                  const sampleVals = firstRow
                    ? Object.values(firstRow).filter(Boolean).slice(0, 4)
                    : [];
                  const confLabel = getTableConfidenceLabel(table.confidence);
                  return (
                    <div
                      key={table.id}
                      className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/50"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {String(idx + 1).padStart(2, '0')}. {table.label}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {table.rowCount} rows × {table.columnCount} columns · Confidence:{' '}
                            {confLabel}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => onNavigate('tables')}
                          >
                            Inspect
                          </Button>
                          {onExtractDetectedTable && (
                            <Button
                              variant="primary"
                              size="xs"
                              onClick={() => onExtractDetectedTable(table)}
                            >
                              Extract
                            </Button>
                          )}
                        </div>
                      </div>

                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {table.fields.slice(0, 6).map((f) => (
                          <span
                            key={f.id}
                            className="rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700"
                          >
                            {f.name}
                          </span>
                        ))}
                      </div>

                      {table.previewRows.length > 0 && table.fields.length > 0 ? (
                        <div className="mt-2 max-h-48 overflow-auto rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                          <ResizableSimpleTable
                            fields={table.fields.slice(0, 6)}
                            rows={table.previewRows.slice(0, 5)}
                            showIndexColumn
                            resetToken={table.id}
                          />
                        </div>
                      ) : (
                        sampleVals.length > 0 && (
                          <p className="mt-1.5 truncate text-[11px] text-slate-600 dark:text-slate-400">
                            Sample: {sampleVals.join(' · ')}
                          </p>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-200 p-2.5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                No structured HTML tables or card lists found on this view. Check{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('find-data')}
                  className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Find Data
                </button>{' '}
                or use <strong>SELECT ELEMENTS</strong>.
              </div>
            )}
          </div>
        </Card>
      )}

      {inspection && inspection.structuredData.length > 0 && (
        <Card
          title="Embedded Metadata Discovered"
          actions={
            <Button variant="ghost" size="xs" onClick={() => onNavigate('find-data')}>
              Open Find Data
            </Button>
          }
        >
          <div className="flex flex-wrap gap-1.5">
            {inspection.structuredData.map((block, idx) => (
              <Badge key={`${block.format}-${idx}`} tone="cyan">
                <Activity className="h-3 w-3" />
                {block.format.toUpperCase()}
                {block.schemaType ? ` · ${block.schemaType}` : ''} ({block.itemCount})
              </Badge>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};
