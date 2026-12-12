import type {
  ExportFormat,
  ExtractionConfig,
  WorkflowCategory,
  WorkflowDefinition,
  WorkflowStep
} from '@/types';
import {
  buildDefaultWorkflowSteps,
  matchWorkflowForPage,
  type PlatformGroup,
  type PlatformWorkflowDefinition,
  type WorkflowPageType
} from './base-workflow';
import {
  PLATFORM_WORKFLOWS,
  getBuiltInWorkflowById
} from './registry';

const CUSTOM_WORKFLOWS_STORAGE_KEY = 'nexora_custom_workflows_v1';

export interface WorkflowStorageAdapter {
  loadCustomWorkflows: () => Promise<WorkflowDefinition[]>;
  saveCustomWorkflows: (workflows: WorkflowDefinition[]) => Promise<void>;
}

export interface CustomWorkflowInput {
  id?: string;
  name: string;
  description: string;
  category?: WorkflowCategory;
  version?: string;
  urlPatterns: string[];
  icon?: string;
  tags?: string[];
  config: Omit<ExtractionConfig, 'id' | 'name'>;
  steps?: WorkflowStep[];
  defaultExportFormat?: ExportFormat;
}

export interface WorkflowExportBundle {
  nexoraWorkflowExportVersion: '1.0.0';
  exportedAt: string;
  workflows: WorkflowDefinition[];
}

export interface WorkflowImportResult {
  imported: WorkflowDefinition[];
  skipped: string[];
  errors: string[];
}

export interface ManagedWorkflowMatch {
  workflow: WorkflowDefinition;
  matched: boolean;
  score: number;
  pageType: WorkflowPageType;
  matchedSignals: string[];
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function cloneWorkflow<T extends WorkflowDefinition>(wf: T): T {
  return deepClone(wf);
}

function createDefaultStorageAdapter(): WorkflowStorageAdapter {
  let memoryStore: WorkflowDefinition[] = [];

  return {
    async loadCustomWorkflows(): Promise<WorkflowDefinition[]> {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        const result = await chrome.storage.local.get(CUSTOM_WORKFLOWS_STORAGE_KEY);
        const list = result[CUSTOM_WORKFLOWS_STORAGE_KEY];
        return Array.isArray(list) ? (list as WorkflowDefinition[]) : [];
      }
      return memoryStore.map((w) => cloneWorkflow(w));
    },
    async saveCustomWorkflows(workflows: WorkflowDefinition[]): Promise<void> {
      memoryStore = workflows.map((w) => cloneWorkflow(w));
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        await chrome.storage.local.set({
          [CUSTOM_WORKFLOWS_STORAGE_KEY]: memoryStore
        });
      }
    }
  };
}

function sanitizeCustomId(raw: string): string {
  const base = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return base || `custom_wf_${Date.now()}`;
}

function matchGlobPattern(url: string, pattern: string): boolean {
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  try {
    return new RegExp(`^${escaped}$`, 'i').test(url);
  } catch {
    return false;
  }
}

function validateImportedWorkflowObject(raw: unknown): {
  valid: boolean;
  workflow?: WorkflowDefinition;
  error?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Workflow entry is not an object.' };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.name !== 'string' || obj.name.trim().length === 0) {
    return { valid: false, error: 'Workflow missing required "name" field.' };
  }
  if (!Array.isArray(obj.urlPatterns)) {
    return { valid: false, error: `Workflow "${obj.name}" missing "urlPatterns" array.` };
  }
  if (!obj.config || typeof obj.config !== 'object') {
    return { valid: false, error: `Workflow "${obj.name}" missing "config" object.` };
  }
  const cfg = obj.config as Record<string, unknown>;
  if (typeof cfg.rowSelector !== 'string' || cfg.rowSelector.trim().length === 0) {
    return { valid: false, error: `Workflow "${obj.name}" missing "config.rowSelector".` };
  }
  if (!Array.isArray(cfg.fields) || cfg.fields.length === 0) {
    return { valid: false, error: `Workflow "${obj.name}" must define at least one field.` };
  }
  if (!cfg.pagination || typeof cfg.pagination !== 'object') {
    return { valid: false, error: `Workflow "${obj.name}" missing "config.pagination".` };
  }

  const now = Date.now();
  const id = typeof obj.id === 'string' && obj.id.trim().length > 0
    ? sanitizeCustomId(obj.id)
    : sanitizeCustomId(obj.name);

  const normalized: WorkflowDefinition = {
    id,
    name: obj.name.trim(),
    description: typeof obj.description === 'string' ? obj.description : '',
    category: (typeof obj.category === 'string' ? obj.category : 'custom') as WorkflowCategory,
    isBuiltIn: false,
    version: typeof obj.version === 'string' ? obj.version : '1.0.0',
    urlPatterns: obj.urlPatterns.filter((u): u is string => typeof u === 'string'),
    icon: typeof obj.icon === 'string' ? obj.icon : undefined,
    tags: Array.isArray(obj.tags)
      ? obj.tags.filter((t): t is string => typeof t === 'string')
      : [],
    config: cloneWorkflow(obj as unknown as WorkflowDefinition).config,
    steps: Array.isArray(obj.steps)
      ? (obj.steps as WorkflowStep[])
      : buildDefaultWorkflowSteps(
          (cfg.pagination as ExtractionConfig['pagination']).mode ?? 'none',
          typeof obj.defaultExportFormat === 'string' ? obj.defaultExportFormat : 'csv'
        ),
    defaultExportFormat: (typeof obj.defaultExportFormat === 'string'
      ? obj.defaultExportFormat
      : 'csv') as ExportFormat,
    createdAt: typeof obj.createdAt === 'number' ? obj.createdAt : now,
    updatedAt: now
  };

  return { valid: true, workflow: normalized };
}

/**
 * Manages built-in platform workflows and user-authored custom workflows
 * including listing by category, URL/DOM matching, CRUD, and JSON import/export.
 */
export class WorkflowManager {
  private readonly storage: WorkflowStorageAdapter;
  private customWorkflows: WorkflowDefinition[] = [];
  private loaded = false;

  constructor(storageAdapter?: WorkflowStorageAdapter) {
    this.storage = storageAdapter ?? createDefaultStorageAdapter();
  }

  async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    const loadedList = await this.storage.loadCustomWorkflows();
    this.customWorkflows = loadedList.map((w) => ({
      ...cloneWorkflow(w),
      isBuiltIn: false
    }));
    this.loaded = true;
  }

  private async persist(): Promise<void> {
    await this.storage.saveCustomWorkflows(this.customWorkflows);
  }

  async listAll(): Promise<WorkflowDefinition[]> {
    await this.ensureLoaded();
    return [...PLATFORM_WORKFLOWS.map((w) => cloneWorkflow(w)), ...this.customWorkflows.map((w) => cloneWorkflow(w))];
  }

  listBuiltIn(): PlatformWorkflowDefinition[] {
    return PLATFORM_WORKFLOWS.map((w) => cloneWorkflow(w));
  }

  async listCustom(): Promise<WorkflowDefinition[]> {
    await this.ensureLoaded();
    return this.customWorkflows.map((w) => cloneWorkflow(w));
  }

  async listByCategory(category: WorkflowCategory): Promise<WorkflowDefinition[]> {
    const all = await this.listAll();
    return all.filter((wf) => wf.category === category);
  }

  listByGroup(group: PlatformGroup): PlatformWorkflowDefinition[] {
    return PLATFORM_WORKFLOWS.filter((wf) => wf.platformGroup === group).map((w) =>
      cloneWorkflow(w)
    );
  }

  async getById(id: string): Promise<WorkflowDefinition | undefined> {
    await this.ensureLoaded();
    const custom = this.customWorkflows.find((wf) => wf.id === id);
    if (custom) return cloneWorkflow(custom);
    const builtIn = getBuiltInWorkflowById(id);
    return builtIn ? cloneWorkflow(builtIn) : undefined;
  }

  /**
   * Matches and ranks both custom and built-in workflows for a given URL and optional DOM.
   */
  async matchForUrlAndDom(url: string, doc?: Document): Promise<ManagedWorkflowMatch[]> {
    await this.ensureLoaded();
    const results: ManagedWorkflowMatch[] = [];

    for (const custom of this.customWorkflows) {
      const patternHit = custom.urlPatterns.some((pat) => matchGlobPattern(url, pat));
      let domHits = 0;
      if (doc && custom.config.rowSelector) {
        try {
          domHits = doc.querySelectorAll(custom.config.rowSelector).length;
        } catch {
          domHits = 0;
        }
      }
      if (patternHit || domHits > 0) {
        const score = Math.min(100, (patternHit ? 75 : 0) + (domHits > 0 ? 20 : 0) + 5);
        results.push({
          workflow: cloneWorkflow(custom),
          matched: true,
          score,
          pageType: 'listing',
          matchedSignals: [
            ...(patternHit ? ['custom-url-pattern'] : []),
            ...(domHits > 0 ? [`dom:${custom.config.rowSelector}(${domHits})`] : [])
          ]
        });
      }
    }

    for (const builtIn of PLATFORM_WORKFLOWS) {
      const match = matchWorkflowForPage(builtIn, url, doc);
      if (match.matched) {
        results.push({
          workflow: cloneWorkflow(builtIn),
          ...match
        });
      }
    }

    results.sort((a, b) => b.score - a.score);
    return results;
  }

  /**
   * Creates or updates a user custom workflow.
   */
  async saveCustomWorkflow(input: CustomWorkflowInput): Promise<WorkflowDefinition> {
    await this.ensureLoaded();
    const now = Date.now();
    let id = input.id ? sanitizeCustomId(input.id) : sanitizeCustomId(input.name);

    // Prevent overwriting a built-in workflow ID
    if (getBuiltInWorkflowById(id)) {
      id = `${id}_custom_${now}`;
    }

    const existingIdx = this.customWorkflows.findIndex((w) => w.id === id);
    const exportFmt = input.defaultExportFormat ?? 'csv';
    const workflow: WorkflowDefinition = {
      id,
      name: input.name.trim(),
      description: input.description.trim(),
      category: input.category ?? 'custom',
      isBuiltIn: false,
      version: input.version ?? '1.0.0',
      urlPatterns: [...input.urlPatterns],
      icon: input.icon ?? 'Workflow',
      tags: input.tags ? [...input.tags] : ['custom'],
      config: {
        ...deepClone(input.config),
        workflowId: id
      },
      steps:
        input.steps && input.steps.length > 0
          ? [...input.steps]
          : buildDefaultWorkflowSteps(input.config.pagination.mode, exportFmt),
      defaultExportFormat: exportFmt,
      createdAt: existingIdx >= 0 ? this.customWorkflows[existingIdx]!.createdAt : now,
      updatedAt: now
    };

    if (existingIdx >= 0) {
      this.customWorkflows[existingIdx] = workflow;
    } else {
      this.customWorkflows.push(workflow);
    }

    await this.persist();
    return cloneWorkflow(workflow);
  }

  /**
   * Duplicates any built-in or custom workflow into a new editable custom workflow.
   */
  async duplicateWorkflow(sourceId: string, newName?: string): Promise<WorkflowDefinition> {
    const source = await this.getById(sourceId);
    if (!source) {
      throw new Error(`Workflow "${sourceId}" not found.`);
    }

    const name = newName?.trim() || `${source.name} (Copy)`;
    let candidateId = sanitizeCustomId(`${source.id}_copy`);
    await this.ensureLoaded();
    let suffix = 2;
    while (
      this.customWorkflows.some((w) => w.id === candidateId) ||
      getBuiltInWorkflowById(candidateId)
    ) {
      candidateId = sanitizeCustomId(`${source.id}_copy_${suffix}`);
      suffix += 1;
    }

    return this.saveCustomWorkflow({
      id: candidateId,
      name,
      description: source.description,
      category: source.category,
      version: source.version,
      urlPatterns: source.urlPatterns,
      icon: source.icon,
      tags: Array.from(new Set([...source.tags, 'custom'])),
      config: cloneWorkflow(source).config,
      steps: cloneWorkflow(source).steps,
      defaultExportFormat: source.defaultExportFormat
    });
  }

  /**
   * Edits an existing custom workflow. Built-in workflows are immutable (duplicate first).
   */
  async editCustomWorkflow(
    id: string,
    patch: Partial<Omit<CustomWorkflowInput, 'id'>>
  ): Promise<WorkflowDefinition> {
    await this.ensureLoaded();
    const idx = this.customWorkflows.findIndex((w) => w.id === id);
    if (idx < 0) {
      if (getBuiltInWorkflowById(id)) {
        throw new Error(`Built-in workflow "${id}" cannot be edited directly; duplicate it first.`);
      }
      throw new Error(`Custom workflow "${id}" not found.`);
    }

    const current = this.customWorkflows[idx]!;
    const updated: WorkflowDefinition = {
      ...current,
      name: patch.name !== undefined ? patch.name.trim() : current.name,
      description: patch.description !== undefined ? patch.description.trim() : current.description,
      category: patch.category ?? current.category,
      version: patch.version ?? current.version,
      urlPatterns: patch.urlPatterns ?? current.urlPatterns,
      icon: patch.icon ?? current.icon,
      tags: patch.tags ?? current.tags,
      config: patch.config
        ? { ...deepClone(patch.config), workflowId: id }
        : current.config,
      steps: patch.steps ?? current.steps,
      defaultExportFormat: patch.defaultExportFormat ?? current.defaultExportFormat,
      updatedAt: Date.now()
    };

    this.customWorkflows[idx] = updated;
    await this.persist();
    return cloneWorkflow(updated);
  }

  /**
   * Deletes a custom workflow by ID. Refuses to delete built-in workflows.
   */
  async deleteCustomWorkflow(id: string): Promise<boolean> {
    await this.ensureLoaded();
    if (getBuiltInWorkflowById(id) && !this.customWorkflows.some((w) => w.id === id)) {
      throw new Error(`Built-in workflow "${id}" cannot be deleted.`);
    }
    const before = this.customWorkflows.length;
    this.customWorkflows = this.customWorkflows.filter((w) => w.id !== id);
    if (this.customWorkflows.length === before) {
      return false;
    }
    await this.persist();
    return true;
  }

  /**
   * Serializes specified workflows (or all custom workflows if omitted) as portable JSON.
   */
  async exportWorkflowsJson(ids?: string[]): Promise<string> {
    await this.ensureLoaded();
    let targets: WorkflowDefinition[];

    if (ids && ids.length > 0) {
      const resolved: WorkflowDefinition[] = [];
      for (const id of ids) {
        const wf = await this.getById(id);
        if (wf) resolved.push(wf);
      }
      targets = resolved;
    } else {
      targets = await this.listCustom();
    }

    const bundle: WorkflowExportBundle = {
      nexoraWorkflowExportVersion: '1.0.0',
      exportedAt: new Date().toISOString(),
      workflows: targets
    };
    return JSON.stringify(bundle, null, 2);
  }

  /**
   * Imports custom workflows from a JSON bundle, array, or single workflow definition.
   */
  async importWorkflowsJson(
    jsonText: string,
    options: { overwriteExisting?: boolean } = {}
  ): Promise<WorkflowImportResult> {
    await this.ensureLoaded();
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch (err) {
      return {
        imported: [],
        skipped: [],
        errors: [`Invalid JSON: ${err instanceof Error ? err.message : String(err)}`]
      };
    }

    let entries: unknown[];
    if (Array.isArray(parsed)) {
      entries = parsed;
    } else if (
      parsed &&
      typeof parsed === 'object' &&
      Array.isArray((parsed as { workflows?: unknown[] }).workflows)
    ) {
      entries = (parsed as { workflows: unknown[] }).workflows;
    } else if (parsed && typeof parsed === 'object') {
      entries = [parsed];
    } else {
      return {
        imported: [],
        skipped: [],
        errors: ['JSON root must be a workflow object, array, or Nexora export bundle.']
      };
    }

    const imported: WorkflowDefinition[] = [];
    const skipped: string[] = [];
    const errors: string[] = [];

    for (const entry of entries) {
      const check = validateImportedWorkflowObject(entry);
      if (!check.valid || !check.workflow) {
        errors.push(check.error ?? 'Unknown validation error.');
        continue;
      }

      let wf = check.workflow;
      // Never collide with built-in workflow IDs
      if (getBuiltInWorkflowById(wf.id)) {
        wf = { ...wf, id: `${wf.id}_imported_${Date.now()}` };
      }

      const existingIdx = this.customWorkflows.findIndex((c) => c.id === wf.id);
      if (existingIdx >= 0) {
        if (options.overwriteExisting) {
          this.customWorkflows[existingIdx] = wf;
          imported.push(cloneWorkflow(wf));
        } else {
          skipped.push(wf.id);
        }
      } else {
        this.customWorkflows.push(wf);
        imported.push(cloneWorkflow(wf));
      }
    }

    if (imported.length > 0) {
      await this.persist();
    }

    return { imported, skipped, errors };
  }
}

export function createWorkflowManager(storageAdapter?: WorkflowStorageAdapter): WorkflowManager {
  return new WorkflowManager(storageAdapter);
}
