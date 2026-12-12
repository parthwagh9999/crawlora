import type {
  BuiltInWorkflowId,
  CleaningRuleConfig,
  ExtractedCellValue,
  ExtractedRecord,
  ExtractionConfig,
  FieldDataType,
  FieldExtractAttribute,
  FieldSchema,
  PaginationStrategy,
  WorkflowDefinition,
  WorkflowStep
} from '@/types';
import {
  extractElementValue,
  normalizeWhitespace,
  resolveAbsoluteUrl,
  safeQuerySelector,
  safeQuerySelectorAll
} from '@/utils/dom-utils';

export type WorkflowPageType = 'listing' | 'search-result' | 'detail' | 'directory';

export type PlatformGroup =
  | 'E-Commerce'
  | 'Local & Travel'
  | 'Real Estate'
  | 'Jobs & Professional'
  | 'Tech & Media';

export type NormalizerHookName =
  | 'trim'
  | 'whitespace'
  | 'currency'
  | 'number'
  | 'rating'
  | 'review-count'
  | 'date'
  | 'phone'
  | 'url'
  | 'email';

export type UniversalFieldPattern =
  | 'title'
  | 'price'
  | 'rating'
  | 'review-count'
  | 'url'
  | 'image'
  | 'phone'
  | 'email'
  | 'address'
  | 'date'
  | 'text';

export interface LayeredFieldSpec {
  key: string;
  name: string;
  dataType: FieldDataType;
  attribute: FieldExtractAttribute;
  required: boolean;
  /** Layer 1: Platform-specific CSS candidate selectors in priority order. */
  candidateSelectors: string[];
  /** Layer 2: Semantic HTML fallback selectors (Microdata, ARIA, standard tags). */
  semanticSelectors: string[];
  /** Layer 3: JSON-LD / Microdata / Open Graph property paths (dot-notation). */
  structuredDataPaths: string[];
  /** Layer 4: Universal pattern fallback applied inside the card/row if selectors miss. */
  universalPattern: UniversalFieldPattern;
  /** Normalizer hook applied to extracted text. */
  normalizer: NormalizerHookName;
}

export interface PageTypeMatcher {
  pathPattern: string;
  pageType: WorkflowPageType;
  description: string;
}

export interface WorkflowValidationRules {
  minFieldsRatio: number;
  requiredFields: string[];
  minRowsForSuccess: number;
  triggerUniversalFallbackOnIncomplete: boolean;
}

export interface PlatformCompatibility {
  requiresLogin: boolean;
  dynamicSpa: boolean;
  rateLimitGuidance: string;
  policyNotes: string;
  knownLimitations: string[];
}

export interface PlatformWorkflowDefinition extends WorkflowDefinition {
  platformGroup: PlatformGroup;
  builtInTemplateId: BuiltInWorkflowId;
  domains: string[];
  pageMatchers: PageTypeMatcher[];
  rowSelectors: string[];
  layeredFields: LayeredFieldSpec[];
  deduplicateKeys: string[];
  validationRules: WorkflowValidationRules;
  compatibility: PlatformCompatibility;
}

export interface WorkflowMatchResult {
  matched: boolean;
  score: number;
  pageType: WorkflowPageType;
  matchedSignals: string[];
}

export interface WorkflowValidationResult {
  valid: boolean;
  completenessRatio: number;
  missingRequiredFields: string[];
  incompleteReasons: string[];
  shouldTriggerFallback: boolean;
}

export interface WorkflowExtractionResult {
  workflowId: string;
  records: ExtractedRecord[];
  rawRowCount: number;
  deduplicatedCount: number;
  usedUniversalFallback: boolean;
  matchedRowSelector?: string;
  matchedFieldSelectors?: Record<string, string>;
  fieldLayerHits: Record<string, 'platform' | 'semantic' | 'structured-data' | 'universal' | 'miss'>;
  validation: WorkflowValidationResult;
}

/**
 * Converts LayeredFieldSpec definitions into standard Layer-1/4 FieldSchema objects.
 */
export function toFieldSchemas(layeredFields: LayeredFieldSpec[]): FieldSchema[] {
  return layeredFields.map((spec, idx) => ({
    id: `fld_${spec.key}_${idx}`,
    name: spec.name,
    key: spec.key,
    selector: spec.candidateSelectors[0] ?? spec.semanticSelectors[0] ?? '*',
    attribute: spec.attribute,
    dataType: spec.dataType,
    sampleValues: [],
    confidence: 0.9,
    nullable: !spec.required,
    enabled: true
  }));
}

/**
 * Generates standard deterministic WorkflowStep sequence for a platform workflow.
 */
export function buildDefaultWorkflowSteps(
  paginationMode: PaginationStrategy['mode'],
  exportFormat: string
): WorkflowStep[] {
  return [
    {
      id: 'step_inspect',
      action: 'inspect',
      description: 'Match page domain, layout type, and available structured data blocks.'
    },
    {
      id: 'step_extract',
      action: 'extract',
      description: 'Extract fields using layered platform, semantic, and universal selectors.'
    },
    {
      id: 'step_paginate',
      action: 'paginate',
      description: `Advance results using ${paginationMode} pagination within safety limits.`
    },
    {
      id: 'step_clean',
      action: 'clean',
      description: 'Normalize whitespace, currencies, ratings, URLs, and dates locally.'
    },
    {
      id: 'step_deduplicate',
      action: 'deduplicate',
      description: 'Remove duplicate records using platform-specific identity keys.'
    },
    {
      id: 'step_export',
      action: 'export',
      description: `Prepare validated dataset for ${exportFormat.toUpperCase()} export.`
    }
  ];
}

/**
 * Helper to construct a complete `Omit<ExtractionConfig, 'id' | 'name'>` from workflow parts.
 */
export function buildWorkflowConfig(params: {
  workflowId: string;
  containerSelector: string;
  rowSelector: string;
  layeredFields: LayeredFieldSpec[];
  pagination: PaginationStrategy;
  deduplicateKeys: string[];
  cleaningRules?: CleaningRuleConfig[];
}): Omit<ExtractionConfig, 'id' | 'name'> {
  return {
    containerSelector: params.containerSelector,
    rowSelector: params.rowSelector,
    fields: toFieldSchemas(params.layeredFields),
    pagination: params.pagination,
    deduplicateRows: true,
    deduplicateByFields: params.deduplicateKeys,
    waitAfterActionMs: params.pagination.delayMs,
    timeoutMs: 15_000,
    cleaningRules: params.cleaningRules ?? [
      {
        id: `${params.workflowId}_trim`,
        type: 'trim-whitespace',
        enabled: true,
        targetFields: '*'
      },
      {
        id: `${params.workflowId}_collapse`,
        type: 'collapse-spaces',
        enabled: true,
        targetFields: '*'
      }
    ],
    workflowId: params.workflowId
  };
}

/**
 * Applies a built-in normalizer hook to a raw string value.
 */
export function applyNormalizerHook(
  rawValue: string,
  hook: NormalizerHookName,
  baseUrl?: string
): ExtractedCellValue {
  const cleaned = normalizeWhitespace(rawValue);
  if (!cleaned) {
    return null;
  }

  switch (hook) {
    case 'trim':
    case 'whitespace':
      return cleaned;
    case 'currency': {
      const match = cleaned.match(/-?\d[\d,]*\.?\d*/);
      if (!match) return cleaned;
      const numeric = Number.parseFloat(match[0].replace(/,/g, ''));
      return Number.isFinite(numeric) ? numeric : cleaned;
    }
    case 'number':
    case 'review-count': {
      const compact = cleaned.match(/(\d+(?:\.\d+)?)\s*([kKmM])\b/);
      if (compact?.[1] && compact[2]) {
        const base = Number.parseFloat(compact[1]);
        const mult = compact[2].toLowerCase() === 'k' ? 1_000 : 1_000_000;
        return Math.round(base * mult);
      }
      const match = cleaned.match(/-?\d[\d,]*\.?\d*/);
      if (!match) return cleaned;
      const num = Number.parseFloat(match[0].replace(/,/g, ''));
      return Number.isFinite(num) ? num : cleaned;
    }
    case 'rating': {
      const match = cleaned.match(/(\d+(?:\.\d+)?)\s*(?:out of\s*\d+|\/\s*\d+|\bstars?\b)?/i);
      if (!match?.[1]) return cleaned;
      const rating = Number.parseFloat(match[1]);
      return Number.isFinite(rating) ? rating : cleaned;
    }
    case 'url':
      return resolveAbsoluteUrl(cleaned, baseUrl);
    case 'email': {
      const match = cleaned.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
      return match ? match[0].toLowerCase() : cleaned;
    }
    case 'phone': {
      const digits = cleaned.replace(/[^\d+]/g, '');
      return digits.length >= 7 ? cleaned : cleaned;
    }
    case 'date': {
      const isoMatch = cleaned.match(/\d{4}-\d{2}-\d{2}/);
      if (isoMatch) return isoMatch[0];
      const parsed = Date.parse(cleaned);
      if (!Number.isNaN(parsed) && /\d{4}/.test(cleaned)) {
        const d = new Date(parsed);
        const yyyy = String(d.getFullYear());
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        return `${yyyy}-${mm}-${dd}`;
      }
      return cleaned;
    }
    default:
      return cleaned;
  }
}

function matchesDomainPattern(hostname: string, pathname: string, pattern: string): boolean {
  const lowerHost = hostname.toLowerCase();
  const [rawHostPart, rawPathPart] = pattern.toLowerCase().split('/');
  const hostPattern = rawHostPart ?? '';

  let hostMatch = false;
  if (hostPattern.endsWith('.*')) {
    const prefix = hostPattern.slice(0, -2);
    hostMatch =
      lowerHost === prefix ||
      lowerHost.endsWith(`.${prefix}`) ||
      lowerHost.includes(`${prefix}.`);
  } else {
    hostMatch = lowerHost === hostPattern || lowerHost.endsWith(`.${hostPattern}`);
  }

  if (!hostMatch) return false;
  if (rawPathPart) {
    return pathname.toLowerCase().startsWith(`/${rawPathPart}`);
  }
  return true;
}

/**
 * Matches a platform workflow against a target URL and optional live Document DOM.
 */
export function matchWorkflowForPage(
  workflow: PlatformWorkflowDefinition,
  url: string,
  doc?: Document
): WorkflowMatchResult {
  const signals: string[] = [];
  let score = 0;
  let pageType: WorkflowPageType = 'listing';

  let parsedUrl: URL | null = null;
  try {
    parsedUrl = new URL(url);
  } catch {
    return { matched: false, score: 0, pageType, matchedSignals: [] };
  }

  const domainHit = workflow.domains.some((d) =>
    matchesDomainPattern(parsedUrl!.hostname, parsedUrl!.pathname, d)
  );
  if (domainHit) {
    score += 65;
    signals.push(`domain:${parsedUrl.hostname}`);
  }

  const fullPath = `${parsedUrl.pathname}${parsedUrl.search}`;
  for (const pm of workflow.pageMatchers) {
    try {
      const rx = new RegExp(pm.pathPattern, 'i');
      if (rx.test(fullPath)) {
        pageType = pm.pageType;
        score += 20;
        signals.push(`path:${pm.pageType}`);
        break;
      }
    } catch {
      // Ignore malformed pattern
    }
  }

  if (doc) {
    for (const rowSel of workflow.rowSelectors) {
      const hits = safeQuerySelectorAll(doc, rowSel);
      if (hits.length > 0) {
        score += 15;
        signals.push(`dom:${rowSel}(${hits.length})`);
        break;
      }
    }
  }

  return {
    matched: domainHit || score >= 75,
    score: Math.min(100, score),
    pageType,
    matchedSignals: signals
  };
}

/**
 * Safely parses JSON-LD blocks from Document without executing any scripts.
 */
export function extractJsonLdItems(doc: Document): Record<string, unknown>[] {
  const scripts = safeQuerySelectorAll(doc, 'script[type="application/ld+json"]');
  const items: Record<string, unknown>[] = [];

  const collectFromNode = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) collectFromNode(child);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (Array.isArray(obj['@graph'])) {
      collectFromNode(obj['@graph']);
    }
    if (Array.isArray(obj.itemListElement)) {
      for (const entry of obj.itemListElement) {
        if (entry && typeof entry === 'object') {
          const rec = entry as Record<string, unknown>;
          if (rec.item && typeof rec.item === 'object') {
            items.push(rec.item as Record<string, unknown>);
          } else {
            items.push(rec);
          }
        }
      }
      return;
    }
    items.push(obj);
  };

  for (const script of scripts) {
    const raw = script.textContent?.trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as unknown;
      collectFromNode(parsed);
    } catch {
      // Ignore invalid JSON-LD blocks safely
    }
  }

  return items;
}

/**
 * Extracts Schema.org Microdata items (`[itemscope]`) into flat/nested property dictionaries.
 */
export function extractMicrodataItems(doc: Document): Record<string, unknown>[] {
  const roots = safeQuerySelectorAll(doc, '[itemscope]').filter(
    (el) => !el.parentElement?.closest('[itemscope]')
  );

  const readScope = (scopeEl: Element): Record<string, unknown> => {
    const record: Record<string, unknown> = {};
    const props = safeQuerySelectorAll(scopeEl, '[itemprop]');
    for (const propEl of props) {
      if (propEl.closest('[itemscope]') !== scopeEl && propEl !== scopeEl) continue;
      const key = propEl.getAttribute('itemprop');
      if (!key) continue;
      if (propEl.hasAttribute('itemscope')) {
        record[key] = readScope(propEl);
      } else {
        const val =
          propEl.getAttribute('content') ||
          propEl.getAttribute('href') ||
          propEl.getAttribute('src') ||
          propEl.getAttribute('datetime') ||
          normalizeWhitespace(propEl.textContent ?? '');
        record[key] = val;
      }
    }
    return record;
  };

  return roots.map(readScope);
}

function getByDotPath(obj: Record<string, unknown>, path: string): string {
  const parts = path.split('.');
  let curr: unknown = obj;
  for (const part of parts) {
    if (!curr || typeof curr !== 'object') return '';
    curr = (curr as Record<string, unknown>)[part];
  }
  if (curr === null || curr === undefined) return '';
  if (typeof curr === 'string' || typeof curr === 'number' || typeof curr === 'boolean') {
    return String(curr);
  }
  return '';
}

function applyUniversalPatternOnRow(
  rowEl: Element,
  pattern: UniversalFieldPattern,
  baseUrl?: string
): string {
  const text = normalizeWhitespace(rowEl.textContent ?? '');

  switch (pattern) {
    case 'title': {
      const heading = safeQuerySelector(rowEl, 'h1, h2, h3, h4, [role="heading"], a[title], strong');
      if (heading) return normalizeWhitespace(heading.textContent ?? '');
      const link = safeQuerySelector(rowEl, 'a[href]');
      if (link) return normalizeWhitespace(link.textContent ?? '');
      return text.split(/\s{2,}|\n/)[0]?.slice(0, 120) ?? '';
    }
    case 'price': {
      const match = text.match(/(?:[$€£¥₹]|USD|EUR|GBP)\s*\d[\d,]*(?:\.\d{1,2})?/i);
      return match ? match[0] : '';
    }
    case 'rating': {
      const match = text.match(/\b([0-5](?:\.\d{1,2})?)\s*(?:out of\s*5|\/\s*5|\bstars?\b|★)/i);
      return match?.[1] ?? '';
    }
    case 'review-count': {
      const match = text.match(/\(?\s*(\d[\d,]*)\s*(?:reviews?|ratings?|votes?)\s*\)?/i);
      return match?.[1] ?? '';
    }
    case 'url': {
      const anchor = rowEl.tagName.toLowerCase() === 'a' ? rowEl : safeQuerySelector(rowEl, 'a[href]');
      const href = anchor?.getAttribute('href') ?? '';
      return href ? resolveAbsoluteUrl(href, baseUrl) : '';
    }
    case 'image': {
      const img = rowEl.tagName.toLowerCase() === 'img' ? rowEl : safeQuerySelector(rowEl, 'img');
      return img ? extractElementValue(img, 'src') : '';
    }
    case 'phone': {
      const tel = safeQuerySelector(rowEl, 'a[href^="tel:"]');
      if (tel) return normalizeWhitespace(tel.textContent ?? '') || (tel.getAttribute('href') ?? '').replace(/^tel:/, '');
      const match = text.match(/(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/);
      return match ? match[0] : '';
    }
    case 'email': {
      const mailto = safeQuerySelector(rowEl, 'a[href^="mailto:"]');
      if (mailto) return (mailto.getAttribute('href') ?? '').replace(/^mailto:/, '').trim();
      const match = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
      return match ? match[0] : '';
    }
    case 'address': {
      const addrEl = safeQuerySelector(rowEl, 'address, [itemprop="address"], [class*="address" i], [class*="location" i]');
      return addrEl ? normalizeWhitespace(addrEl.textContent ?? '') : '';
    }
    case 'date': {
      const timeEl = safeQuerySelector(rowEl, 'time[datetime], time');
      if (timeEl) {
        return timeEl.getAttribute('datetime') ?? normalizeWhitespace(timeEl.textContent ?? '');
      }
      const match = text.match(/\b(?:\d{4}-\d{2}-\d{2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}|\d+\s+(?:hours?|days?|weeks?|months?)\s+ago)\b/i);
      return match ? match[0] : '';
    }
    default:
      return '';
  }
}

/**
 * Validates extracted workflow records against required fields and completeness thresholds.
 */
export function validateWorkflowExtraction(
  workflow: PlatformWorkflowDefinition,
  records: ExtractedRecord[]
): WorkflowValidationResult {
  const rules = workflow.validationRules;
  if (records.length < rules.minRowsForSuccess) {
    return {
      valid: false,
      completenessRatio: 0,
      missingRequiredFields: [...rules.requiredFields],
      incompleteReasons: [
        `Extracted ${records.length} row(s), below minimum ${rules.minRowsForSuccess}.`
      ],
      shouldTriggerFallback: rules.triggerUniversalFallbackOnIncomplete
    };
  }

  const fields = workflow.layeredFields;
  let totalSlots = 0;
  let populatedSlots = 0;
  const missingCounts = new Map<string, number>();

  for (const rec of records) {
    for (const f of fields) {
      totalSlots += 1;
      const val = rec.values[f.key];
      const hasVal = val !== null && val !== undefined && String(val).trim().length > 0;
      if (hasVal) {
        populatedSlots += 1;
      } else {
        missingCounts.set(f.key, (missingCounts.get(f.key) ?? 0) + 1);
      }
    }
  }

  const completenessRatio = totalSlots > 0 ? populatedSlots / totalSlots : 0;
  const missingRequiredFields = rules.requiredFields.filter((reqKey) => {
    const missed = missingCounts.get(reqKey) ?? 0;
    return missed >= records.length; // Required field missing across every record
  });

  const incompleteReasons: string[] = [];
  if (completenessRatio < rules.minFieldsRatio) {
    incompleteReasons.push(
      `Field completeness ${(completenessRatio * 100).toFixed(0)}% is below threshold ${(rules.minFieldsRatio * 100).toFixed(0)}%.`
    );
  }
  if (missingRequiredFields.length > 0) {
    incompleteReasons.push(
      `Missing required field(s): ${missingRequiredFields.join(', ')}.`
    );
  }

  const valid = incompleteReasons.length === 0;
  return {
    valid,
    completenessRatio,
    missingRequiredFields,
    incompleteReasons,
    shouldTriggerFallback: !valid && rules.triggerUniversalFallbackOnIncomplete
  };
}

/**
 * Universal repeating-card / semantic fallback extractor triggered when platform selectors fail.
 */
function runUniversalFallbackRows(
  doc: Document,
  workflow: PlatformWorkflowDefinition
): Element[] {
  // Check semantic repeating elements (<article>, <li>, [role="listitem"], tr, card-like divs)
  const semanticGroups = [
    'main article',
    'article',
    '[role="listitem"]',
    'table tbody tr',
    '[class*="card" i]',
    '[class*="item" i]',
    '[class*="result" i]',
    '[class*="listing" i]'
  ];
  for (const sel of semanticGroups) {
    const matches = safeQuerySelectorAll(doc, sel);
    if (matches.length >= 2) {
      return matches;
    }
  }

  // Fallback: find largest repeated child tag+class group in main or body
  const root = safeQuerySelector(doc, 'main, [role="main"]') ?? doc.body;
  if (!root) return [];

  const groupMap = new Map<string, Element[]>();
  const containers = safeQuerySelectorAll(root, 'div, ul, ol, section');
  for (const container of containers) {
    const children = Array.from(container.children).filter(
      (c) => (c.textContent ?? '').trim().length > 15
    );
    if (children.length < 2) continue;
    const byTag = new Map<string, Element[]>();
    for (const ch of children) {
      const sig = `${ch.tagName}:${ch.classList[0] ?? ''}`;
      const list = byTag.get(sig) ?? [];
      list.push(ch);
      byTag.set(sig, list);
    }
    for (const [sig, list] of byTag.entries()) {
      if (list.length >= 2) {
        const key = `${workflow.id}:${sig}:${container.tagName}`;
        const existing = groupMap.get(key) ?? [];
        if (list.length > existing.length) {
          groupMap.set(key, list);
        }
      }
    }
  }

  let best: Element[] = [];
  for (const list of groupMap.values()) {
    if (list.length > best.length) best = list;
  }
  return best;
}

/**
 * Executes layered extraction for a workflow against a DOM Document with validation
 * and automatic fallback to universal extraction if fields are incomplete.
 */
export function extractWithWorkflow(
  workflow: PlatformWorkflowDefinition,
  doc: Document,
  options: { pageIndex?: number; maxRecords?: number } = {}
): WorkflowExtractionResult {
  const sourceUrl = doc.location?.href ?? doc.baseURI ?? '';
  const pageIndex = options.pageIndex ?? 1;
  const structuredItems = [
    ...extractJsonLdItems(doc),
    ...extractMicrodataItems(doc)
  ];

  const findRowElements = (): {
    rows: Element[];
    usedFallbackRows: boolean;
    matchedSelector?: string;
  } => {
    let singleMatchFallback: { rows: Element[]; selector: string } | null = null;
    for (const sel of workflow.rowSelectors) {
      const matched = safeQuerySelectorAll(doc, sel);
      if (matched.length >= 2) {
        return { rows: matched, usedFallbackRows: false, matchedSelector: sel };
      }
      if (matched.length === 1 && !singleMatchFallback) {
        singleMatchFallback = { rows: matched, selector: sel };
      }
    }
    const universalRows = runUniversalFallbackRows(doc, workflow);
    if (universalRows.length >= 2) {
      return { rows: universalRows, usedFallbackRows: true };
    }
    if (singleMatchFallback) {
      return {
        rows: singleMatchFallback.rows,
        usedFallbackRows: false,
        matchedSelector: singleMatchFallback.selector
      };
    }
    return { rows: universalRows, usedFallbackRows: true };
  };

  const fieldLayerHits: WorkflowExtractionResult['fieldLayerHits'] = {};
  const matchedFieldSelectors: Record<string, string> = {};

  const extractFromRows = (
    rows: Element[],
    forceUniversal: boolean
  ): ExtractedRecord[] => {
    const records: ExtractedRecord[] = [];
    const seenKeys = new Set<string>();
    const limit = options.maxRecords ?? rows.length;
    const scanCap = options.maxRecords !== undefined ? Math.min(rows.length, Math.max(limit * 3, 90)) : rows.length;

    for (let i = 0; i < scanCap && records.length < limit; i += 1) {
      const rowEl = rows[i]!;
      const values: Record<string, ExtractedCellValue> = {};
      const rawValues: Record<string, string> = {};
      const structuredCounterpart = structuredItems[i];

      for (const spec of workflow.layeredFields) {
        let extracted = '';
        let hitLayer: WorkflowExtractionResult['fieldLayerHits'][string] = 'miss';

        if (!forceUniversal) {
          // Layer 1: Platform candidate selectors
          for (const sel of spec.candidateSelectors) {
            const target = sel === ':scope' ? rowEl : safeQuerySelector(rowEl, sel);
            if (target) {
              extracted = extractElementValue(target, spec.attribute);
              if (extracted) {
                hitLayer = 'platform';
                if (!matchedFieldSelectors[spec.key]) matchedFieldSelectors[spec.key] = sel;
                break;
              }
            }
          }
        }

        // Layer 2: Semantic HTML selectors
        if (!extracted) {
          for (const sel of spec.semanticSelectors) {
            const target = sel === ':scope' ? rowEl : safeQuerySelector(rowEl, sel);
            if (target) {
              extracted = extractElementValue(target, spec.attribute);
              if (extracted) {
                hitLayer = 'semantic';
                if (!matchedFieldSelectors[spec.key]) matchedFieldSelectors[spec.key] = sel;
                break;
              }
            }
          }
        }

        // Layer 3: JSON-LD / Microdata fallback
        if (!extracted && structuredCounterpart) {
          for (const path of spec.structuredDataPaths) {
            const val = getByDotPath(structuredCounterpart, path);
            if (val) {
              extracted = val;
              hitLayer = 'structured-data';
              break;
            }
          }
        }

        // Layer 4: Universal pattern fallback
        if (!extracted) {
          const universalVal = applyUniversalPatternOnRow(rowEl, spec.universalPattern, sourceUrl);
          if (universalVal) {
            extracted = universalVal;
            hitLayer = 'universal';
          }
        }

        if (!fieldLayerHits[spec.key] || fieldLayerHits[spec.key] === 'miss') {
          fieldLayerHits[spec.key] = hitLayer;
        }

        rawValues[spec.key] = extracted;
        values[spec.key] = applyNormalizerHook(extracted, spec.normalizer, sourceUrl);
      }

      // Deduplicate by platform deduplicateKeys
      const dedupKey = workflow.deduplicateKeys
        .map((k) => {
          const v = values[k];
          return v === null || v === undefined ? '' : String(v).trim().toLowerCase();
        })
        .filter(Boolean)
        .join('|');

      if (dedupKey && seenKeys.has(dedupKey)) {
        continue;
      }
      if (dedupKey) {
        seenKeys.add(dedupKey);
      }

      records.push({
        id: `${workflow.id}_p${pageIndex}_r${i}`,
        rowIndex: records.length,
        pageIndex,
        sourceUrl,
        extractedAt: Date.now(),
        values,
        rawValues
      });
    }

    return records;
  };

  const { rows, usedFallbackRows, matchedSelector } = findRowElements();
  let records = extractFromRows(rows, usedFallbackRows);
  let validation = validateWorkflowExtraction(workflow, records);
  let usedUniversalFallback = usedFallbackRows;

  // Automatic fallback trigger when platform extraction produces incomplete fields
  if (validation.shouldTriggerFallback && !usedFallbackRows) {
    const fallbackRows = rows.length > 0 ? rows : runUniversalFallbackRows(doc, workflow);
    if (fallbackRows.length > 0) {
      const fallbackRecords = extractFromRows(fallbackRows, true);
      const fallbackValidation = validateWorkflowExtraction(workflow, fallbackRecords);
      if (
        fallbackRecords.length > records.length ||
        fallbackValidation.completenessRatio > validation.completenessRatio
      ) {
        records = fallbackRecords;
        validation = fallbackValidation;
        usedUniversalFallback = true;
      }
    }
  }

  return {
    workflowId: workflow.id,
    records,
    rawRowCount: rows.length,
    deduplicatedCount: Math.max(0, rows.length - records.length),
    usedUniversalFallback,
    matchedRowSelector: matchedSelector,
    matchedFieldSelectors,
    fieldLayerHits,
    validation
  };
}
