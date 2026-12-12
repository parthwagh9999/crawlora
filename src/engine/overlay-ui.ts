import type { FieldSchema } from '@/types';
import type { AnalyzedTable } from '@/engine/table-finder';
import { safeQuerySelector, safeQuerySelectorAll } from '@/utils/dom-utils';

export type PickerGranularity = 'single' | 'repeating';

export interface TableOverlayCallbacks {
  onSelectTable?: (table: AnalyzedTable) => void;
}

export interface PickerHudCallbacks {
  onExit?: () => void;
  onGranularityChange?: (mode: PickerGranularity) => void;
}

export type OverlayHighlightField = Pick<
  FieldSchema,
  'name' | 'key' | 'selector' | 'attribute' | 'dataType' | 'enabled'
>;

export interface HighlightOptions {
  rowSelector?: string;
  fields?: OverlayHighlightField[];
  label?: string;
  color?: string;
  scrollIntoView?: boolean;
}

const OVERLAY_HOST_ID = 'nexora-overlay-host';

interface OverlayColorSpec {
  border: string;
  bg: string;
  badgeBg: string;
}

const OVERLAY_PALETTE: OverlayColorSpec[] = [
  { border: '#4f46e5', bg: 'rgba(79, 70, 229, 0.11)', badgeBg: '#4338ca' }, // Indigo (Title)
  { border: '#059669', bg: 'rgba(5, 150, 105, 0.13)', badgeBg: '#047857' }, // Emerald (Price)
  { border: '#d97706', bg: 'rgba(217, 119, 6, 0.13)', badgeBg: '#b45309' }, // Amber (Rating)
  { border: '#0284c7', bg: 'rgba(2, 132, 199, 0.13)', badgeBg: '#0369a1' }, // Sky (Reviews/Count)
  { border: '#7c3aed', bg: 'rgba(124, 58, 237, 0.12)', badgeBg: '#6d28d9' }, // Violet (Image)
  { border: '#2563eb', bg: 'rgba(37, 99, 235, 0.11)', badgeBg: '#1d4ed8' }, // Blue (URL)
  { border: '#e11d48', bg: 'rgba(225, 29, 72, 0.12)', badgeBg: '#be123c' }, // Rose (ID/Badge)
  { border: '#0d9488', bg: 'rgba(13, 148, 136, 0.12)', badgeBg: '#0f766e' } // Teal (Date/Extra)
];

function getFieldOverlayColor(field: OverlayHighlightField, idx: number): OverlayColorSpec {
  const lower = `${field.name} ${field.key}`.toLowerCase();
  if (field.dataType === 'currency' || /price|cost|mrp|salary|amount/.test(lower)) {
    return OVERLAY_PALETTE[1]!;
  }
  if (field.dataType === 'rating' || /rating|stars|score/.test(lower)) {
    return OVERLAY_PALETTE[2]!;
  }
  if (/review|count|votes|qty|sold/.test(lower)) {
    return OVERLAY_PALETTE[3]!;
  }
  if (field.dataType === 'image' || field.attribute === 'src' || /image|img|thumb|photo/.test(lower)) {
    return OVERLAY_PALETTE[4]!;
  }
  if (field.dataType === 'url' || field.attribute === 'href' || /url|link|href/.test(lower)) {
    return OVERLAY_PALETTE[5]!;
  }
  if (/asin|sku|id|badge|ship|discount|sale/.test(lower)) {
    return OVERLAY_PALETTE[6]!;
  }
  if (/title|name|product|headline/.test(lower)) {
    return OVERLAY_PALETTE[0]!;
  }
  return OVERLAY_PALETTE[idx % OVERLAY_PALETTE.length]!;
}

interface TrackedTableEntry {
  table: AnalyzedTable;
  targetEl: Element;
  outline: HTMLElement;
  badge: HTMLButtonElement;
}

interface TrackedHighlightEntry {
  targetEl: Element;
  box: HTMLElement;
  chip?: HTMLElement;
  tightText: boolean;
}

interface OverlayState {
  host: HTMLElement | null;
  shadow: ShadowRoot | null;
  container: HTMLElement | null;
  hoverBox: HTMLElement | null;
  hoverBadge: HTMLElement | null;
  hudRoot: HTMLElement | null;
  tableLayers: HTMLElement | null;
  highlightLayers: HTMLElement | null;
  tableEntries: TrackedTableEntry[];
  highlightEntries: TrackedHighlightEntry[];
  hoverTargetEl: Element | null;
  hoverBadgeLabel: string;
  repositionCleanup: (() => void) | null;
  rafId: number | null;
}

const stateMap = new WeakMap<Document, OverlayState>();

function getState(doc: Document): OverlayState {
  let state = stateMap.get(doc);
  if (!state) {
    state = {
      host: null,
      shadow: null,
      container: null,
      hoverBox: null,
      hoverBadge: null,
      hudRoot: null,
      tableLayers: null,
      highlightLayers: null,
      tableEntries: [],
      highlightEntries: [],
      hoverTargetEl: null,
      hoverBadgeLabel: '',
      repositionCleanup: null,
      rafId: null
    };
    stateMap.set(doc, state);
  }
  return state;
}

function buildOverlayStyles(): string {
  return `
    :host {
      all: initial;
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      pointer-events: none;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .nx-root {
      position: fixed;
      inset: 0;
      pointer-events: none;
    }
    .nx-box {
      position: fixed;
      box-sizing: border-box;
      border-radius: 5px;
      pointer-events: none;
      transition: border-color 120ms ease, background 120ms ease;
    }
    .nx-table-outline {
      border: 2px solid #4f46e5;
      background: rgba(79, 70, 229, 0.05);
      box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.65) inset;
    }
    .nx-table-badge {
      position: fixed;
      pointer-events: auto;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 999px;
      border: 1px solid #3730a3;
      background: #312e81;
      color: #f8fafc;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.02em;
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.25);
      transform: translateY(-100%);
      margin-top: -4px;
      white-space: nowrap;
    }
    .nx-table-badge:hover {
      background: #4338ca;
    }
    .nx-highlight-outline {
      border: 2px solid #0ea5e9;
      background: rgba(14, 165, 233, 0.12);
    }
    .nx-sibling-outline {
      border: 1px dashed rgba(79, 70, 229, 0.55);
      background: rgba(79, 70, 229, 0.03);
    }
    .nx-field-chip {
      position: fixed;
      padding: 1px 6px;
      border-radius: 4px;
      color: #ffffff;
      font-size: 10px;
      font-weight: 700;
      line-height: 14px;
      pointer-events: none;
      white-space: nowrap;
      box-shadow: 0 2px 6px rgba(15, 23, 42, 0.24);
      transform: translateY(-100%);
      margin-top: -1px;
    }
    .nx-selection-pill {
      position: fixed;
      padding: 3px 9px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.92);
      color: #f8fafc;
      border: 1px solid rgba(99, 102, 241, 0.65);
      font-size: 11px;
      font-weight: 700;
      pointer-events: none;
      white-space: nowrap;
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.3);
      transform: translateY(-100%);
      margin-top: -4px;
    }
    .nx-hover-outline {
      border: 2px solid #4f46e5;
      background: rgba(79, 70, 229, 0.14);
    }
    .nx-hover-badge {
      position: fixed;
      padding: 3px 8px;
      border-radius: 5px;
      background: #0f172a;
      color: #f8fafc;
      font-size: 11px;
      font-weight: 600;
      pointer-events: none;
      white-space: nowrap;
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.28);
    }
    .nx-hud {
      position: fixed;
      top: 16px;
      right: 16px;
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 12px;
      border-radius: 10px;
      background: rgba(15, 23, 42, 0.94);
      color: #f8fafc;
      border: 1px solid rgba(148, 163, 184, 0.28);
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.35);
      font-size: 12px;
    }
    .nx-hud-title {
      font-weight: 700;
      color: #e2e8f0;
      margin-right: 4px;
    }
    .nx-seg {
      display: inline-flex;
      background: rgba(30, 41, 59, 0.9);
      border-radius: 7px;
      padding: 2px;
      border: 1px solid rgba(148, 163, 184, 0.22);
    }
    .nx-seg-btn {
      border: none;
      background: transparent;
      color: #cbd5e1;
      padding: 4px 9px;
      font-size: 11px;
      font-weight: 600;
      border-radius: 5px;
      cursor: pointer;
    }
    .nx-seg-btn[data-active="true"] {
      background: #4f46e5;
      color: #ffffff;
    }
    .nx-exit-btn {
      border: 1px solid rgba(248, 113, 113, 0.45);
      background: rgba(239, 68, 68, 0.16);
      color: #fecaca;
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
    }
    .nx-exit-btn:hover {
      background: rgba(239, 68, 68, 0.3);
      color: #ffffff;
    }
  `;
}

interface SimpleRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

function toSimpleRect(rect: DOMRect): SimpleRect {
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height
  };
}

/**
 * Resolves a visible element for a field target when the selector matched a tiny
 * screen-reader node (such as `.a-price .a-offscreen`).
 */
function resolveVisibleFieldNode(el: Element): Element {
  const rect = el.getBoundingClientRect();
  if ((rect.width <= 3 || rect.height <= 3 || rect.left < -300) && el.parentElement) {
    const priceWrap = el.closest('.a-price');
    if (priceWrap) {
      const wr = priceWrap.getBoundingClientRect();
      if (wr.width > 4 && wr.height > 4) return priceWrap;
    }
    let parent: Element | null = el.parentElement;
    for (let i = 0; i < 2 && parent; i += 1) {
      const pr = parent.getBoundingClientRect();
      if (pr.width > 6 && pr.height > 6 && pr.left >= -50) {
        return parent;
      }
      parent = parent.parentElement;
    }
  }
  return el;
}

/**
 * Computes a tight bounding box around actual scraped text/media content rather than
 * stretched full-width flex/block containers.
 */
function getTightOverlayRect(el: Element, doc: Document, tightText: boolean): SimpleRect {
  const baseRect = el.getBoundingClientRect();
  if (!tightText) {
    return toSimpleRect(baseRect);
  }

  const tag = el.tagName.toLowerCase();
  if (tag === 'img' || tag === 'svg' || el.querySelector('img')) {
    return toSimpleRect(baseRect);
  }

  const textLen = (el.textContent ?? '').trim().length;
  if (textLen > 0 && textLen <= 260 && typeof doc.createRange === 'function') {
    try {
      const range = doc.createRange();
      range.selectNodeContents(el);
      const rRect = range.getBoundingClientRect();
      if (rRect.width >= 6 && rRect.height >= 8) {
        const left = Math.max(baseRect.left, rRect.left) - 2;
        const top = Math.max(baseRect.top, rRect.top) - 1;
        const right = Math.min(baseRect.right, rRect.right) + 2;
        const bottom = Math.min(baseRect.bottom, rRect.bottom) + 1;
        if (right > left + 4 && bottom > top + 4) {
          return {
            left,
            top,
            right,
            bottom,
            width: right - left,
            height: bottom - top
          };
        }
      }
    } catch {
      // Fall back to element bounding rect
    }
  }

  return toSimpleRect(baseRect);
}

/**
 * Computes tight table container bounds around actual matched rows rather than
 * full-bleed parent wrappers or empty side margins.
 */
function getTightTableBoundsRect(table: AnalyzedTable, targetEl: Element, doc: Document): SimpleRect {
  const containerRect = targetEl.getBoundingClientRect();
  if (!table.rowSelector) {
    return toSimpleRect(containerRect);
  }

  const rows = safeQuerySelectorAll(doc, table.rowSelector).filter(
    (r) => r.isConnected && (targetEl === r || targetEl.contains(r))
  );
  if (rows.length === 0) {
    return toSimpleRect(containerRect);
  }

  let minLeft = Infinity;
  let minTop = Infinity;
  let maxRight = -Infinity;
  let maxBottom = -Infinity;
  let count = 0;

  for (const row of rows.slice(0, 16)) {
    const rr = row.getBoundingClientRect();
    if (rr.width <= 2 || rr.height <= 2) continue;
    minLeft = Math.min(minLeft, rr.left);
    minTop = Math.min(minTop, rr.top);
    maxRight = Math.max(maxRight, rr.right);
    maxBottom = Math.max(maxBottom, rr.bottom);
    count += 1;
  }

  if (count === 0) {
    return toSimpleRect(containerRect);
  }

  const left = Math.max(containerRect.left, minLeft);
  const top = Math.max(containerRect.top, minTop);
  const right = Math.min(containerRect.right, maxRight);
  const bottom = Math.min(containerRect.bottom, maxBottom);
  if (right > left + 8 && bottom > top + 8) {
    return {
      left,
      top,
      right,
      bottom,
      width: right - left,
      height: bottom - top
    };
  }
  return toSimpleRect(containerRect);
}

function positionBox(box: HTMLElement, rect: SimpleRect): void {
  box.style.left = `${Math.round(rect.left)}px`;
  box.style.top = `${Math.round(rect.top)}px`;
  box.style.width = `${Math.max(4, Math.round(rect.width))}px`;
  box.style.height = `${Math.max(4, Math.round(rect.height))}px`;
}

function syncAllPositions(state: OverlayState, doc: Document): void {
  const vh = doc.defaultView?.innerHeight ?? 900;
  const vw = doc.defaultView?.innerWidth ?? 1440;

  for (const entry of state.tableEntries) {
    if (!entry.targetEl.isConnected) {
      entry.outline.style.display = 'none';
      entry.badge.style.display = 'none';
      continue;
    }
    const rect = getTightTableBoundsRect(entry.table, entry.targetEl, doc);
    const outOfView =
      rect.bottom < -40 || rect.top > vh + 40 || rect.right < -40 || rect.left > vw + 40;
    if (outOfView && rect.width === 0 && rect.height === 0) {
      entry.outline.style.display = 'none';
      entry.badge.style.display = 'none';
      continue;
    }
    entry.outline.style.display = 'block';
    entry.badge.style.display = 'inline-flex';
    positionBox(entry.outline, rect);
    entry.badge.style.left = `${Math.max(4, Math.round(rect.left))}px`;
    entry.badge.style.top = `${Math.max(28, Math.round(rect.top))}px`;
  }

  for (const entry of state.highlightEntries) {
    if (!entry.targetEl.isConnected) {
      entry.box.style.display = 'none';
      if (entry.chip) entry.chip.style.display = 'none';
      continue;
    }
    const rect = getTightOverlayRect(entry.targetEl, doc, entry.tightText);
    const outOfView =
      rect.bottom < -20 || rect.top > vh + 20 || rect.right < -20 || rect.left > vw + 20;
    if (outOfView || rect.width <= 1 || rect.height <= 1) {
      entry.box.style.display = 'none';
      if (entry.chip) entry.chip.style.display = 'none';
      continue;
    }
    entry.box.style.display = 'block';
    positionBox(entry.box, rect);
    if (entry.chip) {
      entry.chip.style.display = 'inline-block';
      entry.chip.style.left = `${Math.max(4, Math.round(rect.left))}px`;
      entry.chip.style.top = `${Math.max(18, Math.round(rect.top))}px`;
    }
  }

  if (state.hoverBox && state.hoverBadge) {
    if (state.hoverTargetEl && state.hoverTargetEl.isConnected) {
      const rect = getTightOverlayRect(state.hoverTargetEl, doc, false);
      state.hoverBox.style.display = 'block';
      positionBox(state.hoverBox, rect);
      state.hoverBadge.style.display = 'block';
      state.hoverBadge.textContent = state.hoverBadgeLabel;
      state.hoverBadge.style.left = `${Math.max(4, Math.round(rect.left))}px`;
      state.hoverBadge.style.top = `${Math.max(4, Math.round(rect.top) - 24)}px`;
    } else {
      state.hoverBox.style.display = 'none';
      state.hoverBadge.style.display = 'none';
    }
  }
}

function ensureRepositionListeners(state: OverlayState, doc: Document): void {
  if (state.repositionCleanup) return;
  const view = doc.defaultView;
  if (!view) return;

  const onReposition = (): void => {
    syncAllPositions(state, doc);
  };

  view.addEventListener('scroll', onReposition, { capture: true, passive: true });
  doc.addEventListener('scroll', onReposition, { capture: true, passive: true });
  view.addEventListener('resize', onReposition, { passive: true });

  state.repositionCleanup = () => {
    if (state.rafId !== null && typeof view.cancelAnimationFrame === 'function') {
      view.cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    view.removeEventListener('scroll', onReposition, { capture: true });
    doc.removeEventListener('scroll', onReposition, { capture: true });
    view.removeEventListener('resize', onReposition);
  };
}

function ensureOverlayRoot(doc: Document): OverlayState {
  const state = getState(doc);
  if (state.host && state.host.isConnected && state.container) {
    ensureRepositionListeners(state, doc);
    return state;
  }

  const existing = doc.getElementById(OVERLAY_HOST_ID);
  if (existing) {
    existing.remove();
  }

  const host = doc.createElement('div');
  host.id = OVERLAY_HOST_ID;
  host.setAttribute('data-nexora-overlay', 'true');
  host.style.position = 'fixed';
  host.style.inset = '0';
  host.style.zIndex = '2147483647';
  host.style.pointerEvents = 'none';

  const mountTarget = doc.body ?? doc.documentElement;
  mountTarget.appendChild(host);

  let shadow: ShadowRoot | null = null;
  let rootParent: ShadowRoot | HTMLElement = host;
  if (typeof host.attachShadow === 'function') {
    shadow = host.attachShadow({ mode: 'open' });
    rootParent = shadow;
  }

  const styleEl = doc.createElement('style');
  styleEl.textContent = buildOverlayStyles();
  rootParent.appendChild(styleEl);

  const container = doc.createElement('div');
  container.className = 'nx-root';
  rootParent.appendChild(container);

  const tableLayers = doc.createElement('div');
  const highlightLayers = doc.createElement('div');
  const hoverBox = doc.createElement('div');
  hoverBox.className = 'nx-box nx-hover-outline';
  hoverBox.style.display = 'none';

  const hoverBadge = doc.createElement('div');
  hoverBadge.className = 'nx-hover-badge';
  hoverBadge.style.display = 'none';

  const hudRoot = doc.createElement('div');

  container.appendChild(tableLayers);
  container.appendChild(highlightLayers);
  container.appendChild(hoverBox);
  container.appendChild(hoverBadge);
  container.appendChild(hudRoot);

  state.host = host;
  state.shadow = shadow;
  state.container = container;
  state.tableLayers = tableLayers;
  state.highlightLayers = highlightLayers;
  state.hoverBox = hoverBox;
  state.hoverBadge = hoverBadge;
  state.hudRoot = hudRoot;

  ensureRepositionListeners(state, doc);
  return state;
}

export function isOverlayEventTarget(target: EventTarget | null, doc: Document): boolean {
  if (!target || typeof target !== 'object' || !('nodeType' in target)) return false;
  const node = target as Node;
  const host = doc.getElementById(OVERLAY_HOST_ID);
  if (!host) return false;
  if (node === host || host.contains(node)) return true;
  if (host.shadowRoot && host.shadowRoot.contains(node)) return true;
  return false;
}

/**
 * Renders numbered table overlays ("TABLE 01 · 125×8 · High") tightly around each detected table's rows.
 */
export function showTableOverlays(
  tables: AnalyzedTable[],
  doc: Document = document,
  callbacks: TableOverlayCallbacks = {}
): number {
  const state = ensureOverlayRoot(doc);
  if (!state.tableLayers) return 0;

  state.tableLayers.innerHTML = '';
  state.tableEntries = [];

  tables.forEach((table, idx) => {
    const matches = safeQuerySelectorAll(doc, table.selector);
    const targetEl = matches[0];
    if (!targetEl) return;

    const outline = doc.createElement('div');
    outline.className = 'nx-box nx-table-outline';

    const badge = doc.createElement('button');
    badge.type = 'button';
    badge.className = 'nx-table-badge';
    const num = String(idx + 1).padStart(2, '0');
    badge.textContent = `TABLE ${num} · ${table.rowCount}×${table.columnCount} · ${table.confidenceLevel}`;
    badge.setAttribute('data-table-id', table.id);

    badge.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      callbacks.onSelectTable?.(table);
    });

    state.tableLayers!.appendChild(outline);
    state.tableLayers!.appendChild(badge);
    state.tableEntries.push({ table, targetEl, outline, badge });
  });

  syncAllPositions(state, doc);
  return state.tableEntries.length;
}

/**
 * Highlights scraped rows and individual fields with tight, multi-colored bounding boxes
 * rather than oversized full-container wrappers.
 */
export function highlightElementsBySelector(
  selector: string,
  options: HighlightOptions = {},
  doc: Document = document
): number {
  const state = ensureOverlayRoot(doc);
  if (!state.highlightLayers) return 0;

  if (state.tableLayers) {
    state.tableLayers.innerHTML = '';
    state.tableEntries = [];
  }
  state.highlightLayers.innerHTML = '';
  state.highlightEntries = [];

  const activeFields = (options.fields ?? []).filter((f) => f.enabled);
  const hasRowSelector = Boolean(options.rowSelector);

  if (hasRowSelector && options.rowSelector) {
    const scopeEl = selector ? safeQuerySelector(doc, selector) : null;
    let rows = scopeEl
      ? safeQuerySelectorAll(scopeEl, options.rowSelector)
      : safeQuerySelectorAll(doc, options.rowSelector);
    if (rows.length === 0 && scopeEl) {
      rows = safeQuerySelectorAll(doc, options.rowSelector);
    }

    if (rows.length === 0) return 0;

    if (options.scrollIntoView && typeof rows[0]!.scrollIntoView === 'function') {
      rows[0]!.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    const displayRows = rows.slice(0, 28);
    let highlighted = 0;
    const labelApplied = new Set<string>();

    displayRows.forEach((row, rIdx) => {
      // Subtle tight dashed box around each scraped card/row (no giant outer container box)
      const rowBox = doc.createElement('div');
      rowBox.className = 'nx-box nx-sibling-outline';
      if (options.color) {
        rowBox.style.borderColor = options.color;
      }

      let rowChip: HTMLElement | undefined;
      if (rIdx === 0 && options.label) {
        rowChip = doc.createElement('div');
        rowChip.className = 'nx-selection-pill';
        rowChip.textContent = `${options.label} (${rows.length} rows)`;
        state.highlightLayers!.appendChild(rowChip);
      }

      state.highlightLayers!.appendChild(rowBox);
      state.highlightEntries.push({
        targetEl: row,
        box: rowBox,
        chip: rowChip,
        tightText: false
      });
      highlighted += 1;

      // Multi-color tight boxes over every scraped column element inside this row
      activeFields.forEach((field, fIdx) => {
        if (!field.selector || field.selector === ':scope') return;
        const matchedNode = safeQuerySelector(row, field.selector);
        if (!matchedNode) return;
        const visibleNode = resolveVisibleFieldNode(matchedNode);

        const colorSpec = getFieldOverlayColor(field, fIdx);
        const fieldBox = doc.createElement('div');
        fieldBox.className = 'nx-box nx-highlight-outline';
        fieldBox.style.borderColor = colorSpec.border;
        fieldBox.style.background = colorSpec.bg;

        let chip: HTMLElement | undefined;
        if (!labelApplied.has(field.key) && rIdx < 2) {
          const checkRect = getTightOverlayRect(visibleNode, doc, true);
          if (checkRect.width > 4 && checkRect.height > 4) {
            labelApplied.add(field.key);
            chip = doc.createElement('div');
            chip.className = 'nx-field-chip';
            chip.style.background = colorSpec.badgeBg;
            chip.textContent = field.name;
            state.highlightLayers!.appendChild(chip);
          }
        }

        state.highlightLayers!.appendChild(fieldBox);
        state.highlightEntries.push({
          targetEl: visibleNode,
          box: fieldBox,
          chip,
          tightText: true
        });
      });
    });

    syncAllPositions(state, doc);
    return highlighted;
  }

  // Fallback when only a direct element selector is provided (tight boxes per element)
  const elements = safeQuerySelectorAll(doc, selector);
  if (elements.length === 0) return 0;

  if (options.scrollIntoView && typeof elements[0]!.scrollIntoView === 'function') {
    elements[0]!.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  let highlighted = 0;
  for (const el of elements.slice(0, 60)) {
    const colorSpec = OVERLAY_PALETTE[highlighted % OVERLAY_PALETTE.length]!;
    const box = doc.createElement('div');
    box.className = 'nx-box nx-highlight-outline';
    box.style.borderColor = options.color || colorSpec.border;
    box.style.background = options.color ? 'rgba(14, 165, 233, 0.12)' : colorSpec.bg;
    state.highlightLayers.appendChild(box);
    state.highlightEntries.push({ targetEl: el, box, tightText: true });
    highlighted += 1;
  }

  syncAllPositions(state, doc);
  return highlighted;
}

/**
 * Renders the floating picker HUD with granularity toggle and Exit Selection button.
 */
export function renderPickerHud(
  granularity: PickerGranularity,
  doc: Document = document,
  callbacks: PickerHudCallbacks = {},
  hudTitle?: string
): void {
  const state = ensureOverlayRoot(doc);
  if (!state.hudRoot) return;

  state.hudRoot.innerHTML = '';

  const hud = doc.createElement('div');
  hud.className = 'nx-hud';
  hud.setAttribute('data-nexora-hud', 'true');

  const title = doc.createElement('span');
  title.className = 'nx-hud-title';
  title.textContent = hudTitle || 'CRAWLORA Selector';

  const seg = doc.createElement('div');
  seg.className = 'nx-seg';

  const singleBtn = doc.createElement('button');
  singleBtn.type = 'button';
  singleBtn.className = 'nx-seg-btn';
  singleBtn.textContent = 'Single Element';
  singleBtn.setAttribute('data-granularity', 'single');
  singleBtn.setAttribute('data-active', String(granularity === 'single'));
  singleBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    callbacks.onGranularityChange?.('single');
  });

  const groupBtn = doc.createElement('button');
  groupBtn.type = 'button';
  groupBtn.className = 'nx-seg-btn';
  groupBtn.textContent = 'Repeating Group';
  groupBtn.setAttribute('data-granularity', 'repeating');
  groupBtn.setAttribute('data-active', String(granularity === 'repeating'));
  groupBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    callbacks.onGranularityChange?.('repeating');
  });

  seg.appendChild(singleBtn);
  seg.appendChild(groupBtn);

  const exitBtn = doc.createElement('button');
  exitBtn.type = 'button';
  exitBtn.className = 'nx-exit-btn';
  exitBtn.textContent = 'Exit Selection';
  exitBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    callbacks.onExit?.();
  });

  hud.appendChild(title);
  hud.appendChild(seg);
  hud.appendChild(exitBtn);

  state.hudRoot.appendChild(hud);
}

/**
 * Updates the live hover outline and badge while the element picker is active.
 */
export function updatePickerHoverOverlay(
  targetEl: Element | null,
  badgeLabel: string,
  doc: Document = document
): void {
  const state = ensureOverlayRoot(doc);
  state.hoverTargetEl = targetEl;
  state.hoverBadgeLabel = badgeLabel;
  syncAllPositions(state, doc);
}

/**
 * Highlights all sibling elements matching a generalized repeating selector.
 */
export function highlightPickerSiblings(
  elements: Element[],
  doc: Document = document
): void {
  const state = ensureOverlayRoot(doc);
  if (!state.highlightLayers) return;

  state.highlightLayers.innerHTML = '';
  state.highlightEntries = [];
  for (const el of elements.slice(0, 120)) {
    const box = doc.createElement('div');
    box.className = 'nx-box nx-sibling-outline';
    state.highlightLayers.appendChild(box);
    state.highlightEntries.push({ targetEl: el, box, tightText: true });
  }
  syncAllPositions(state, doc);
}

/**
 * Removes all CRAWLORA overlays and detaches reposition listeners from the document.
 */
export function clearOverlays(doc: Document = document): void {
  const state = getState(doc);
  state.repositionCleanup?.();
  state.repositionCleanup = null;
  state.tableEntries = [];
  state.highlightEntries = [];
  state.hoverTargetEl = null;
  state.hoverBadgeLabel = '';

  if (state.host && state.host.isConnected) {
    state.host.remove();
  }
  const stray = doc.getElementById(OVERLAY_HOST_ID);
  if (stray) {
    stray.remove();
  }

  state.host = null;
  state.shadow = null;
  state.container = null;
  state.hoverBox = null;
  state.hoverBadge = null;
  state.hudRoot = null;
  state.tableLayers = null;
  state.highlightLayers = null;
}

export function getOverlayHostElement(doc: Document = document): HTMLElement | null {
  return doc.getElementById(OVERLAY_HOST_ID);
}
