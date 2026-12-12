import type {
  ExtractedCellValue,
  ExtractedRecord,
  ExtractionConfig,
  ExtractionProgress,
  FieldSchema,
  StructuredDataBlock
} from '@/types';
import {
  extractElementValue,
  isElementVisible,
  normalizeWhitespace,
  safeQuerySelector,
  safeQuerySelectorAll
} from '@/utils/dom-utils';
import { extractUnstructuredEntities } from '@/engine/detector/structured-data';

export interface ExtractDocumentOptions {
  pageIndex?: number;
  startRowIndex?: number;
  sourceUrl?: string;
  seenHashes?: Set<string>;
}

export interface ChunkedExtractionCallbacks {
  onBatch?: (records: ExtractedRecord[], pageIndex: number) => void;
  onProgress?: (progress: ExtractionProgress) => void;
  onComplete?: (records: ExtractedRecord[], progress: ExtractionProgress) => void;
  onError?: (error: string, partialRecords: ExtractedRecord[]) => void;
}

export interface ChunkedExtractionOptions {
  sessionId: string;
  chunkSize?: number;
  pageIndex?: number;
  startRowIndex?: number;
  sourceUrl?: string;
  seenHashes?: Set<string>;
}

export interface ExtractionRunController {
  pause: () => void;
  resume: () => void;
  stop: () => void;
  getStatus: () => 'running' | 'paused' | 'stopped' | 'completed';
  promise: Promise<ExtractedRecord[]>;
}

function isSensitivePasswordNode(el: Element | null): boolean {
  if (!el) return false;
  if (el.tagName.toLowerCase() === 'input') {
    const type = (el.getAttribute('type') ?? 'text').toLowerCase();
    if (type === 'password') return true;
  }
  return el.querySelector('input[type="password"]') !== null;
}

function computeRowSignature(
  values: Record<string, ExtractedCellValue>,
  dedupFields?: string[]
): string {
  const keys =
    dedupFields && dedupFields.length > 0
      ? dedupFields
      : Object.keys(values).sort();
  return keys
    .map((k) => normalizeWhitespace(String(values[k] ?? '')).toLowerCase())
    .join('\u0001');
}

function buildTableRowMatrixLookup(
  tableEl: HTMLTableElement
): Map<HTMLTableRowElement, string[]> {
  const lookup = new Map<HTMLTableRowElement, string[]>();
  const allRows = Array.from(tableEl.rows).filter(
    (tr) => tr.closest('table') === tableEl
  );
  const occupied = new Map<string, string>();

  for (let r = 0; r < allRows.length; r += 1) {
    const tr = allRows[r]!;
    const rowValues: string[] = [];
    let c = 0;

    const cells = Array.from(tr.children).filter((child) => {
      const tag = child.tagName.toLowerCase();
      return tag === 'th' || tag === 'td';
    });

    for (const cell of cells) {
      while (occupied.has(`${r}:${c}`)) {
        rowValues[c] = occupied.get(`${r}:${c}`)!;
        c += 1;
      }

      const rawColSpan = Number(cell.getAttribute('colspan') ?? '1');
      const rawRowSpan = Number(cell.getAttribute('rowspan') ?? '1');
      const colSpan = Number.isFinite(rawColSpan) && rawColSpan > 1 ? Math.min(rawColSpan, 50) : 1;
      const rowSpan = Number.isFinite(rawRowSpan) && rawRowSpan > 1 ? Math.min(rawRowSpan, 50) : 1;
      const text = isSensitivePasswordNode(cell)
        ? ''
        : normalizeWhitespace(cell.textContent ?? '');

      for (let dr = 0; dr < rowSpan; dr += 1) {
        for (let dc = 0; dc < colSpan; dc += 1) {
          if (dr === 0) {
            rowValues[c + dc] = text;
          } else {
            occupied.set(`${r + dr}:${c + dc}`, text);
          }
        }
      }
      c += colSpan;
    }

    while (occupied.has(`${r}:${c}`)) {
      rowValues[c] = occupied.get(`${r}:${c}`)!;
      c += 1;
    }

    lookup.set(tr, rowValues);
  }

  return lookup;
}

function hasColspanOrRowspanInTable(tableEl: HTMLTableElement): boolean {
  return tableEl.querySelector('td[colspan], td[rowspan], th[colspan], th[rowspan]') !== null;
}

/**
 * Expands collapsible sections or detail row toggles inside the target container before extraction.
 */
export function triggerExpandableControls(
  root: ParentNode,
  expandSelector?: string
): number {
  if (!expandSelector) return 0;
  const controls = safeQuerySelectorAll(root, expandSelector);
  let expandedCount = 0;
  for (const ctrl of controls) {
    if (!isElementVisible(ctrl)) continue;
    const expanded = ctrl.getAttribute('aria-expanded');
    if (expanded === 'true') continue;
    if (ctrl instanceof HTMLElement) {
      ctrl.click();
      expandedCount += 1;
    }
  }
  return expandedCount;
}

function extractSingleRow(
  rowEl: Element,
  activeFields: FieldSchema[],
  config: ExtractionConfig,
  rowIndex: number,
  pageIndex: number,
  sourceUrl: string,
  tableMatrixLookup: Map<HTMLTableRowElement, string[]> | null
): ExtractedRecord | null {
  // Skip pure ARIA header rows if rowSelector matched all [role="row"]
  if (
    rowEl.getAttribute('role') === 'row' &&
    rowEl.querySelector('[role="columnheader"]') !== null &&
    rowEl.querySelector('[role="cell"], [role="gridcell"]') === null
  ) {
    return null;
  }

  const values: Record<string, ExtractedCellValue> = {};
  const rawValues: Record<string, string> = {};
  const warnings: string[] = [];
  let hasAnyValue = false;

  const matrixRow =
    tableMatrixLookup && rowEl.tagName.toLowerCase() === 'tr'
      ? tableMatrixLookup.get(rowEl as HTMLTableRowElement)
      : undefined;

  for (const field of activeFields) {
    let rawValue = '';

    if (
      matrixRow &&
      typeof field.columnIndex === 'number' &&
      field.attribute === 'text'
    ) {
      rawValue = matrixRow[field.columnIndex] ?? '';
    } else {
      const target =
        field.selector === ':scope' || !field.selector
          ? rowEl
          : safeQuerySelector(rowEl, field.selector);

      if (target) {
        if (isSensitivePasswordNode(target)) {
          warnings.push(`Skipped password input for field "${field.name}".`);
          rawValue = '';
        } else if (!config.includeHiddenColumns && !isElementVisible(target) && target.tagName.toLowerCase() !== 'img') {
          rawValue = '';
        } else {
          rawValue = extractElementValue(target, field.attribute, field.dataAttribute);
        }
      }
    }

    if (rawValue.length > 0) {
      hasAnyValue = true;
    }

    rawValues[field.key] = rawValue;
    values[field.key] = rawValue.length > 0 ? rawValue : null;
  }

  if (!hasAnyValue) {
    return null;
  }

  return {
    id: `rec_${pageIndex}_${rowIndex}_${Date.now().toString(36)}`,
    rowIndex,
    pageIndex,
    sourceUrl,
    extractedAt: Date.now(),
    values,
    rawValues,
    warnings: warnings.length > 0 ? warnings : undefined
  };
}

/**
 * Synchronously extracts matching records from a Document according to ExtractionConfig.
 */
export function extractRecordsFromDocument(
  doc: Document,
  config: ExtractionConfig,
  options: ExtractDocumentOptions = {}
): { records: ExtractedRecord[]; duplicatesSkipped: number } {
  const pageIndex = options.pageIndex ?? 0;
  const startRowIndex = options.startRowIndex ?? 0;
  const sourceUrl = options.sourceUrl ?? doc.location?.href ?? config.targetUrl ?? '';
  const seenHashes = options.seenHashes ?? new Set<string>();

  const container: ParentNode =
    (config.containerSelector ? safeQuerySelector(doc, config.containerSelector) : null) ??
    doc;

  if (config.expandSelector) {
    triggerExpandableControls(container, config.expandSelector);
  }

  let rowEls = safeQuerySelectorAll(container, config.rowSelector);
  if (rowEls.length === 0 && container !== doc) {
    rowEls = safeQuerySelectorAll(doc, config.rowSelector);
  }

  // If container is an HTML table with colspan/rowspan, precompute matrix lookup for accurate cell extraction
  let tableMatrixLookup: Map<HTMLTableRowElement, string[]> | null = null;
  const tableEl =
    container instanceof Element && container.tagName.toLowerCase() === 'table'
      ? (container as HTMLTableElement)
      : rowEls[0]?.closest('table');
  if (tableEl && hasColspanOrRowspanInTable(tableEl)) {
    tableMatrixLookup = buildTableRowMatrixLookup(tableEl);
  }

  const activeFields = config.fields.filter((f) => f.enabled);
  const records: ExtractedRecord[] = [];
  let duplicatesSkipped = 0;

  for (let i = 0; i < rowEls.length; i += 1) {
    if (config.maxRecords && records.length >= config.maxRecords) {
      break;
    }

    const rowEl = rowEls[i]!;
    const record = extractSingleRow(
      rowEl,
      activeFields,
      config,
      startRowIndex + records.length,
      pageIndex,
      sourceUrl,
      tableMatrixLookup
    );
    if (!record) continue;

    if (config.deduplicateRows) {
      const sig = computeRowSignature(record.values, config.deduplicateByFields);
      if (seenHashes.has(sig)) {
        duplicatesSkipped += 1;
        continue;
      }
      seenHashes.add(sig);
    }

    records.push(record);
  }

  return { records, duplicatesSkipped };
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Extracts rows in non-blocking chunks with pause/resume/stop control and progress callbacks.
 */
export function startChunkedExtraction(
  doc: Document,
  config: ExtractionConfig,
  options: ChunkedExtractionOptions,
  callbacks: ChunkedExtractionCallbacks = {}
): ExtractionRunController {
  const stateRef: { current: 'running' | 'paused' | 'stopped' | 'completed' } = {
    current: 'running'
  };
  const chunkSize = Math.max(10, options.chunkSize ?? 60);
  const pageIndex = options.pageIndex ?? 0;
  const startRowIndex = options.startRowIndex ?? 0;
  const sourceUrl = options.sourceUrl ?? doc.location?.href ?? config.targetUrl ?? '';
  const seenHashes = options.seenHashes ?? new Set<string>();
  const startedAt = Date.now();
  const collected: ExtractedRecord[] = [];
  let duplicatesSkipped = 0;

  let resumeResolver: (() => void) | null = null;

  const waitIfPaused = async (): Promise<void> => {
    while (stateRef.current === 'paused') {
      await new Promise<void>((resolve) => {
        resumeResolver = resolve;
      });
    }
  };

  const promise = (async (): Promise<ExtractedRecord[]> => {
    try {
      const container: ParentNode =
        (config.containerSelector ? safeQuerySelector(doc, config.containerSelector) : null) ??
        doc;

      if (config.expandSelector) {
        triggerExpandableControls(container, config.expandSelector);
      }

      let rowEls = safeQuerySelectorAll(container, config.rowSelector);
      if (rowEls.length === 0 && container !== doc) {
        rowEls = safeQuerySelectorAll(doc, config.rowSelector);
      }

      let tableMatrixLookup: Map<HTMLTableRowElement, string[]> | null = null;
      const tableEl =
        container instanceof Element && container.tagName.toLowerCase() === 'table'
          ? (container as HTMLTableElement)
          : rowEls[0]?.closest('table');
      if (tableEl && hasColspanOrRowspanInTable(tableEl)) {
        tableMatrixLookup = buildTableRowMatrixLookup(tableEl);
      }

      const activeFields = config.fields.filter((f) => f.enabled);
      const maxPages = config.pagination?.maxPages || 1;

      for (let i = 0; i < rowEls.length; i += chunkSize) {
        await waitIfPaused();
        if (stateRef.current === 'stopped') {
          break;
        }

        const slice = rowEls.slice(i, i + chunkSize);
        const batch: ExtractedRecord[] = [];

        for (const rowEl of slice) {
          if (config.maxRecords && collected.length >= config.maxRecords) {
            break;
          }

          const record = extractSingleRow(
            rowEl,
            activeFields,
            config,
            startRowIndex + collected.length,
            pageIndex,
            sourceUrl,
            tableMatrixLookup
          );
          if (!record) continue;

          if (config.deduplicateRows) {
            const sig = computeRowSignature(record.values, config.deduplicateByFields);
            if (seenHashes.has(sig)) {
              duplicatesSkipped += 1;
              continue;
            }
            seenHashes.add(sig);
          }

          collected.push(record);
          batch.push(record);
        }

        if (batch.length > 0) {
          callbacks.onBatch?.(batch, pageIndex);
        }

        const elapsedMs = Date.now() - startedAt;
        const isStoppedNow =
          (stateRef.current as 'running' | 'paused' | 'stopped' | 'completed') === 'stopped';
        const progress: ExtractionProgress = {
          sessionId: options.sessionId,
          status: isStoppedNow ? 'cancelled' : 'running',
          currentPage: pageIndex + 1,
          maxPages,
          recordsExtracted: collected.length + duplicatesSkipped,
          uniqueRecords: collected.length,
          duplicatesSkipped,
          elapsedMs,
          currentAction: `Extracting records (${Math.min(i + chunkSize, rowEls.length)}/${rowEls.length} scanned)`
        };
        callbacks.onProgress?.(progress);

        if (config.maxRecords && collected.length >= config.maxRecords) {
          break;
        }

        if (i + chunkSize < rowEls.length) {
          await yieldToMainThread();
        }
      }

      const finalStatus = stateRef.current === 'stopped' ? 'cancelled' : 'completed';
      stateRef.current = stateRef.current === 'stopped' ? 'stopped' : 'completed';
      const finalProgress: ExtractionProgress = {
        sessionId: options.sessionId,
        status: finalStatus,
        currentPage: pageIndex + 1,
        maxPages,
        recordsExtracted: collected.length + duplicatesSkipped,
        uniqueRecords: collected.length,
        duplicatesSkipped,
        elapsedMs: Date.now() - startedAt,
        currentAction: finalStatus === 'cancelled' ? 'Stopped by user' : 'Extraction complete'
      };
      callbacks.onComplete?.(collected, finalProgress);
      return collected;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Extraction failed';
      callbacks.onError?.(message, collected);
      return collected;
    }
  })();

  return {
    pause: () => {
      if (stateRef.current === 'running') {
        stateRef.current = 'paused';
      }
    },
    resume: () => {
      if (stateRef.current === 'paused') {
        stateRef.current = 'running';
        resumeResolver?.();
        resumeResolver = null;
      }
    },
    stop: () => {
      stateRef.current = 'stopped';
      resumeResolver?.();
      resumeResolver = null;
    },
    getStatus: () => stateRef.current,
    promise
  };
}

function flattenObject(
  input: Record<string, unknown>,
  prefix = '',
  out: Record<string, ExtractedCellValue> = {}
): Record<string, ExtractedCellValue> {
  for (const [key, val] of Object.entries(input)) {
    if (key === '@context') continue;
    const fullKey = prefix ? `${prefix}_${key}` : key;
    if (val === null || val === undefined) {
      continue;
    }
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      out[fullKey] = val;
    } else if (Array.isArray(val)) {
      const primitiveItems = val.filter(
        (v) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
      );
      if (primitiveItems.length > 0) {
        out[fullKey] = primitiveItems.join(', ');
      }
    } else if (typeof val === 'object') {
      flattenObject(val as Record<string, unknown>, fullKey, out);
    }
  }
  return out;
}

/**
 * Converts parsed StructuredDataBlock entries (JSON-LD ItemList, Microdata, OpenGraph)
 * into tabular ExtractedRecord[] items for direct preview and export.
 */
export function extractRecordsFromStructuredData(
  blocks: StructuredDataBlock[],
  sourceUrl: string
): ExtractedRecord[] {
  const records: ExtractedRecord[] = [];
  const now = Date.now();

  for (const block of blocks) {
    const rawItems = Array.isArray(block.rawData) ? block.rawData : [block.rawData];
    for (const item of rawItems) {
      // Unwrap Schema.org ItemList itemListElement entries
      if (Array.isArray(item['itemListElement'])) {
        for (const listEntry of item['itemListElement']) {
          if (typeof listEntry === 'object' && listEntry !== null) {
            const entryObj = listEntry as Record<string, unknown>;
            const inner =
              typeof entryObj['item'] === 'object' && entryObj['item'] !== null
                ? (entryObj['item'] as Record<string, unknown>)
                : entryObj;
            const flat = flattenObject(inner);
            const rawValues: Record<string, string> = {};
            for (const [k, v] of Object.entries(flat)) {
              rawValues[k] = String(v ?? '');
            }
            records.push({
              id: `sd_${records.length}_${now.toString(36)}`,
              rowIndex: records.length,
              pageIndex: 0,
              sourceUrl,
              extractedAt: now,
              values: flat,
              rawValues
            });
          }
        }
        continue;
      }

      const flat = flattenObject(item);
      if (Object.keys(flat).length === 0) continue;
      const rawValues: Record<string, string> = {};
      for (const [k, v] of Object.entries(flat)) {
        rawValues[k] = String(v ?? '');
      }
      records.push({
        id: `sd_${records.length}_${now.toString(36)}`,
        rowIndex: records.length,
        pageIndex: 0,
        sourceUrl,
        extractedAt: now,
        values: flat,
        rawValues
      });
    }
  }

  return records;
}

/**
 * Extracts unstructured page entities (prices, emails, phones, dates, links, images)
 * as uniform ExtractedRecord entries.
 */
export function extractUnstructuredRecords(
  doc: Document,
  sourceUrl?: string
): ExtractedRecord[] {
  const resolvedUrl = sourceUrl ?? doc.location?.href ?? '';
  const entities = extractUnstructuredEntities(doc);
  const now = Date.now();
  const records: ExtractedRecord[] = [];

  const pushEntity = (kind: string, value: string, extra?: string): void => {
    records.push({
      id: `ent_${records.length}_${now.toString(36)}`,
      rowIndex: records.length,
      pageIndex: 0,
      sourceUrl: resolvedUrl,
      extractedAt: now,
      values: {
        entity_type: kind,
        value,
        label: extra ?? null
      },
      rawValues: {
        entity_type: kind,
        value,
        label: extra ?? ''
      }
    });
  };

  for (const p of entities.prices) pushEntity('price', p);
  for (const e of entities.emails) pushEntity('email', e);
  for (const ph of entities.phones) pushEntity('phone', ph);
  for (const d of entities.dates) pushEntity('date', d);
  for (const r of entities.ratings) pushEntity('rating', r);
  for (const l of entities.links) pushEntity('link', l.href, l.text);
  for (const img of entities.images) pushEntity('image', img.src, img.alt);

  return records;
}
