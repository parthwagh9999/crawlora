import React, { useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  Edit3,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  Workflow
} from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { Card } from '@/ui/components/Card';
import type { ExtractionConfig, WorkflowDefinition } from '@/types';
import type { PlatformGroup, PlatformWorkflowDefinition } from '@/workflows';
import { matchWorkflowsForUrl, WORKFLOW_PLATFORM_GROUPS } from '@/ui/services/workflows-catalog';

export interface WorkflowsViewProps {
  currentUrl: string;
  builtInWorkflows: PlatformWorkflowDefinition[];
  customWorkflows: WorkflowDefinition[];
  currentConfig: ExtractionConfig;
  onRunWorkflow: (wf: WorkflowDefinition) => void;
  onLoadWorkflow: (wf: WorkflowDefinition) => void;
  onSaveCustomWorkflow: (wf: WorkflowDefinition) => void;
  onDeleteCustomWorkflow: (id: string) => void;
  onImportWorkflowsJson: (workflows: WorkflowDefinition[]) => void;
}

type GroupFilter = 'all' | PlatformGroup | 'custom';

export const WorkflowsView: React.FC<WorkflowsViewProps> = ({
  currentUrl,
  builtInWorkflows,
  customWorkflows,
  currentConfig,
  onRunWorkflow,
  onLoadWorkflow,
  onSaveCustomWorkflow,
  onDeleteCustomWorkflow,
  onImportWorkflowsJson
}) => {
  const [groupFilter, setGroupFilter] = useState<GroupFilter>('all');
  const [query, setQuery] = useState('');
  const [editingWorkflow, setEditingWorkflow] = useState<WorkflowDefinition | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const allWorkflows: WorkflowDefinition[] = useMemo(
    () => [...customWorkflows, ...builtInWorkflows],
    [customWorkflows, builtInWorkflows]
  );

  const matchedIds = useMemo(
    () => new Set(matchWorkflowsForUrl(currentUrl, allWorkflows).map((w) => w.id)),
    [currentUrl, allWorkflows]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allWorkflows.filter((wf) => {
      if (groupFilter === 'custom') {
        if (wf.isBuiltIn) return false;
      } else if (groupFilter !== 'all') {
        const pGroup = (wf as Partial<PlatformWorkflowDefinition>).platformGroup;
        if (pGroup !== groupFilter) return false;
      }

      if (!q) return true;
      return (
        wf.name.toLowerCase().includes(q) ||
        wf.description.toLowerCase().includes(q) ||
        wf.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [allWorkflows, groupFilter, query]);

  const handleSaveCurrentAsCustom = () => {
    const now = Date.now();
    let domainPattern = '*';
    if (currentUrl) {
      try {
        domainPattern = `*${new URL(currentUrl).hostname}*`;
      } catch {
        domainPattern = '*';
      }
    }
    const newWf: WorkflowDefinition = {
      id: `custom-${now}`,
      name: currentConfig.name || 'Custom Workflow',
      description: `Custom recipe for ${currentConfig.rowSelector}`,
      category: 'custom',
      isBuiltIn: false,
      version: '1.0.0',
      urlPatterns: [domainPattern],
      tags: ['custom'],
      config: {
        targetUrl: currentConfig.targetUrl,
        containerSelector: currentConfig.containerSelector,
        rowSelector: currentConfig.rowSelector,
        fields: currentConfig.fields.map((f) => ({ ...f })),
        pagination: { ...currentConfig.pagination },
        expandSelector: currentConfig.expandSelector,
        includeHiddenColumns: currentConfig.includeHiddenColumns,
        deduplicateRows: currentConfig.deduplicateRows,
        maxRecords: currentConfig.maxRecords,
        waitAfterActionMs: currentConfig.waitAfterActionMs,
        timeoutMs: currentConfig.timeoutMs,
        cleaningRules: [...currentConfig.cleaningRules]
      },
      steps: [
        { id: `step-1-${now}`, action: 'extract', description: 'Extract configured fields' },
        { id: `step-2-${now}`, action: 'clean', description: 'Apply cleaning & deduplication' }
      ],
      defaultExportFormat: 'csv',
      createdAt: now,
      updatedAt: now
    };
    onSaveCustomWorkflow(newWf);
    setStatusMsg(`Saved "${newWf.name}" to custom workflows.`);
  };

  const handleDuplicate = (wf: WorkflowDefinition) => {
    const now = Date.now();
    const copy: WorkflowDefinition = {
      ...wf,
      id: `custom-${now}`,
      name: `${wf.name} (Copy)`,
      isBuiltIn: false,
      category: 'custom',
      createdAt: now,
      updatedAt: now
    };
    onSaveCustomWorkflow(copy);
    setStatusMsg(`Duplicated "${wf.name}" as custom workflow.`);
  };

  const handleExportAllCustom = () => {
    const payload = JSON.stringify(
      customWorkflows.length > 0 ? customWorkflows : builtInWorkflows,
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `crawlora_workflows_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.workflows) ? parsed.workflows : [parsed];
      const normalized: WorkflowDefinition[] = list
        .filter((item: unknown): item is WorkflowDefinition =>
          Boolean(item && typeof item === 'object' && 'name' in item && 'config' in item)
        )
        .map((item: WorkflowDefinition, idx: number) => ({
          ...item,
          id: item.isBuiltIn
            ? `imported-${Date.now()}-${idx}`
            : item.id || `imported-${Date.now()}-${idx}`,
          isBuiltIn: false,
          category: 'custom' as const,
          updatedAt: Date.now()
        }));
      onImportWorkflowsJson(normalized);
      setStatusMsg(`Imported ${normalized.length} workflow(s).`);
    } catch {
      setStatusMsg('Invalid workflow JSON file.');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Workflows &amp; Recipes ({builtInWorkflows.length} Built-in + {customWorkflows.length}{' '}
            Custom)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            20 platform workflows across 5 categories plus custom JSON recipes
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="primary" size="xs" onClick={handleSaveCurrentAsCustom}>
            <Plus className="h-3.5 w-3.5" />
            <span>Save Current</span>
          </Button>
          <Button variant="outline" size="xs" onClick={() => fileInputRef.current?.click()}>
            <Upload className="h-3.5 w-3.5" />
            <span>Import</span>
          </Button>
          <Button variant="outline" size="xs" onClick={handleExportAllCustom}>
            <Download className="h-3.5 w-3.5" />
            <span>Export</span>
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={handleImportFile}
          />
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200">
          {statusMsg}
        </div>
      )}

      {/* Edit Inline Form */}
      {editingWorkflow && (
        <Card title={`Edit Workflow: ${editingWorkflow.name}`}>
          <div className="space-y-2.5 text-xs">
            <div>
              <label className="mb-1 block font-medium">Name</label>
              <input
                type="text"
                value={editingWorkflow.name}
                onChange={(e) => setEditingWorkflow({ ...editingWorkflow, name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Description</label>
              <textarea
                rows={2}
                value={editingWorkflow.description}
                onChange={(e) =>
                  setEditingWorkflow({ ...editingWorkflow, description: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block font-medium">Row Selector</label>
                <input
                  type="text"
                  value={editingWorkflow.config.rowSelector}
                  onChange={(e) =>
                    setEditingWorkflow({
                      ...editingWorkflow,
                      config: { ...editingWorkflow.config, rowSelector: e.target.value }
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">URL Pattern</label>
                <input
                  type="text"
                  value={editingWorkflow.urlPatterns.join(', ')}
                  onChange={(e) =>
                    setEditingWorkflow({
                      ...editingWorkflow,
                      urlPatterns: e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean)
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="xs" onClick={() => setEditingWorkflow(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="xs"
                onClick={() => {
                  onSaveCustomWorkflow({ ...editingWorkflow, updatedAt: Date.now() });
                  setEditingWorkflow(null);
                  setStatusMsg('Workflow updated.');
                }}
              >
                Save Changes
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Search & Category Tabs */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter workflows by name, platform, or tag..."
            className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setGroupFilter('all')}
            className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
              groupFilter === 'all'
                ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            All ({allWorkflows.length})
          </button>
          {WORKFLOW_PLATFORM_GROUPS.map((grp) => (
            <button
              key={grp}
              type="button"
              onClick={() => setGroupFilter(grp)}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                groupFilter === grp
                  ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {grp}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setGroupFilter('custom')}
            className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
              groupFilter === 'custom'
                ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            Saved Custom ({customWorkflows.length})
          </button>
        </div>
      </div>

      {/* Workflow Cards */}
      <div className="space-y-2.5">
        {filtered.map((wf) => {
          const isMatched = matchedIds.has(wf.id);
          const platformWf = wf as Partial<PlatformWorkflowDefinition>;
          return (
            <Card key={wf.id} bodyClassName="p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Workflow className="h-3.5 w-3.5 text-indigo-500" />
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {wf.name}
                    </h4>
                    <Badge tone={wf.isBuiltIn ? 'neutral' : 'cyan'}>
                      {platformWf.platformGroup ?? (wf.isBuiltIn ? 'Built-in' : 'Custom')}
                    </Badge>
                    {isMatched && <Badge tone="emerald">Compatible with active tab</Badge>}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {wf.description}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                    <span>Mode: {wf.config.pagination.mode}</span>
                    <span>·</span>
                    <span>Export: {wf.defaultExportFormat.toUpperCase()}</span>
                    <span>·</span>
                    <span>{wf.config.fields.length} fields</span>
                    {platformWf.compatibility?.rateLimitGuidance && (
                      <>
                        <span>·</span>
                        <span className="truncate">{platformWf.compatibility.rateLimitGuidance}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="xs" onClick={() => handleDuplicate(wf)} title="Duplicate">
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                  {!wf.isBuiltIn && (
                    <>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => setEditingWorkflow(wf)}
                        title="Edit workflow"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => onDeleteCustomWorkflow(wf.id)}
                        title="Delete workflow"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                      </Button>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <Button variant="outline" size="xs" onClick={() => onLoadWorkflow(wf)}>
                    <span>Configure</span>
                  </Button>
                  <Button variant="primary" size="xs" onClick={() => onRunWorkflow(wf)}>
                    <Play className="h-3.5 w-3.5" />
                    <span>Run</span>
                  </Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
};
