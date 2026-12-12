import type { SelectorPickMode, SelectorPickResult } from '@/types';
import {
  cssEscape,
  generateRelativeSelector,
  generateUniqueSelector,
  normalizeWhitespace,
  safeQuerySelector,
  safeQuerySelectorAll
} from '@/utils/dom-utils';
import {
  clearOverlays,
  highlightPickerSiblings,
  isOverlayEventTarget,
  renderPickerHud,
  updatePickerHoverOverlay,
  type PickerGranularity
} from '@/engine/overlay-ui';

export interface PickerSelectionDetails extends SelectorPickResult {
  granularity: PickerGranularity;
  containerSelector: string;
  relativeSelector: string;
  badgeLabel: string;
  explanation: string;
}

export interface ElementPickerOptions {
  mode: SelectorPickMode;
  containerSelector?: string;
  rowSelector?: string;
  targetTableId?: string;
  initialGranularity?: PickerGranularity;
}

export interface ElementPickerCallbacks {
  onSelect?: (result: PickerSelectionDetails) => void;
  onCancel?: () => void;
  onGranularityChange?: (granularity: PickerGranularity) => void;
}

export interface ActivePickerHandle {
  stop: () => void;
  setGranularity: (granularity: PickerGranularity) => void;
  getGranularity: () => PickerGranularity;
}

const activePickers = new WeakMap<Document, ActivePickerHandle>();

const TRANSIENT_CLASSES = new Set([
  'active',
  'selected',
  'hover',
  'focus',
  'open',
  'first',
  'last',
  'odd',
  'even',
  'spa-item'
]);

function getStableClassList(el: Element): string[] {
  return Array.from(el.classList).filter((cls) => {
    if (!cls || cls.length > 48) return false;
    if (TRANSIENT_CLASSES.has(cls.toLowerCase())) return false;
    if (/^(is-|has-|js-)/.test(cls)) return false;
    if (/[:/\[\]]/.test(cls)) return false;
    return true;
  });
}

/**
 * Produces a user-friendly element badge label for the hover tooltip.
 */
export function classifyElementBadge(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const cls = el.className.toLowerCase();
  const itemprop = (el.getAttribute('itemprop') ?? '').toLowerCase();
  const text = normalizeWhitespace(el.textContent ?? '');

  if (tag === 'img') return 'Image';
  if (tag === 'a') return 'Link';
  if (tag === 'tr' || el.getAttribute('role') === 'row') return 'Table Row';
  if (tag === 'td' || tag === 'th' || el.getAttribute('role') === 'cell' || el.getAttribute('role') === 'gridcell') {
    return 'Table Cell';
  }
  if (tag === 'table' || el.getAttribute('role') === 'table' || el.getAttribute('role') === 'grid') {
    return 'Table';
  }
  if (/price|salary|amount/.test(cls) || itemprop === 'price' || /^[$€£¥₹]\s*\d/.test(text)) {
    return 'Price';
  }
  if (/rating|star/.test(cls) || itemprop === 'ratingvalue') return 'Rating';
  if (/product-card/.test(cls)) return 'Product Card';
  if (/listing-card|job-card|card/.test(cls)) return 'Listing Card';
  if (/^h[1-4]$/.test(tag) || /title|name/.test(cls)) return 'Heading';
  if (tag === 'button' || el.getAttribute('role') === 'button') return 'Button';
  if (/phone|tel/.test(cls)) return 'Phone';
  if (/address|location/.test(cls)) return 'Address';
  return tag.toUpperCase();
}

function buildSiblingMatchSelector(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const stable = getStableClassList(el).slice(0, 2);
  if (stable.length > 0) {
    return `${tag}.${stable.map((c) => cssEscape(c)).join('.')}`;
  }
  return tag;
}

function findRepeatingAncestorOrSelf(
  el: Element,
  maxClimb = 4
): { item: Element; parent: Element; siblings: Element[]; itemSelector: string } | null {
  let current: Element | null = el;
  let steps = 0;

  while (current && steps <= maxClimb && current.tagName.toLowerCase() !== 'body') {
    const parent: Element | null = current.parentElement;
    if (parent) {
      const candidateSeg = buildSiblingMatchSelector(current);
      const directMatches = Array.from(parent.children).filter((child) => {
        if (child.tagName.toLowerCase() !== current!.tagName.toLowerCase()) return false;
        const currentClasses = getStableClassList(current!);
        if (currentClasses.length === 0) return true;
        return currentClasses.slice(0, 2).every((c) => child.classList.contains(c));
      });

      if (directMatches.length >= 2) {
        const parentSel = generateUniqueSelector(parent);
        return {
          item: current,
          parent,
          siblings: directMatches,
          itemSelector: `${parentSel} > ${candidateSeg}`
        };
      }
    }
    current = parent;
    steps += 1;
  }

  return null;
}

function stripNthOfType(selector: string): string {
  return selector.replace(/:nth-of-type\(\d+\)/g, '');
}

/**
 * Generalizes a clicked element into a repeating sibling selector using parent/sibling
 * structure and generateRelativeSelector.
 */
export function generalizeRepeatingSelector(
  el: Element,
  explicitContainer?: Element | null
): {
  selector: string;
  containerSelector: string;
  relativeSelector: string;
  matchedElements: Element[];
} {
  const doc = el.ownerDocument ?? document;

  if (explicitContainer && explicitContainer.contains(el) && el !== explicitContainer) {
    const rel = generateRelativeSelector(el, explicitContainer);
    const generalizedRel = stripNthOfType(rel);
    const containerSel = generateUniqueSelector(explicitContainer);
    const fullSel =
      generalizedRel === ':scope'
        ? containerSel
        : `${containerSel} ${generalizedRel}`;
    const matches = safeQuerySelectorAll(doc, fullSel);
    if (matches.length >= 2) {
      return {
        selector: fullSel,
        containerSelector: containerSel,
        relativeSelector: generalizedRel,
        matchedElements: matches
      };
    }
  }

  const repeating = findRepeatingAncestorOrSelf(el);
  if (repeating) {
    const containerSel = generateUniqueSelector(repeating.parent);
    if (repeating.item === el) {
      const matches = safeQuerySelectorAll(doc, repeating.itemSelector);
      return {
        selector: repeating.itemSelector,
        containerSelector: containerSel,
        relativeSelector: ':scope',
        matchedElements: matches.length > 0 ? matches : repeating.siblings
      };
    }

    const relFromItem = stripNthOfType(generateRelativeSelector(el, repeating.item));
    const combined = `${repeating.itemSelector} ${relFromItem}`;
    const matches = safeQuerySelectorAll(doc, combined);
    if (matches.length >= 2) {
      return {
        selector: combined,
        containerSelector: repeating.itemSelector,
        relativeSelector: relFromItem,
        matchedElements: matches
      };
    }

    return {
      selector: repeating.itemSelector,
      containerSelector: containerSel,
      relativeSelector: ':scope',
      matchedElements: repeating.siblings
    };
  }

  const unique = generateUniqueSelector(el);
  return {
    selector: unique,
    containerSelector: el.parentElement ? generateUniqueSelector(el.parentElement) : 'body',
    relativeSelector: ':scope',
    matchedElements: [el]
  };
}

function collectElementAttributes(el: Element): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const attr of Array.from(el.attributes)) {
    if (attr.name === 'style') continue;
    attrs[attr.name] = attr.value;
  }
  return attrs;
}

function inferPickedFieldHints(
  el: Element,
  badgeLabel: string,
  sampleText: string
): {
  suggestedName: string;
  suggestedAttribute: 'text' | 'href' | 'src';
  suggestedDataType: 'text' | 'url' | 'image' | 'currency' | 'rating' | 'phone' | 'email';
} {
  const tag = el.tagName.toLowerCase();
  if (tag === 'img') {
    return { suggestedName: 'Image', suggestedAttribute: 'src', suggestedDataType: 'image' };
  }
  if (tag === 'a' && el.hasAttribute('href') && badgeLabel === 'Link') {
    const label = sampleText && sampleText.length <= 24 ? `${sampleText} URL` : 'Link URL';
    return { suggestedName: label, suggestedAttribute: 'href', suggestedDataType: 'url' };
  }
  if (badgeLabel === 'Price') {
    return { suggestedName: 'Price Detail', suggestedAttribute: 'text', suggestedDataType: 'currency' };
  }
  if (badgeLabel === 'Rating') {
    return { suggestedName: 'Rating Detail', suggestedAttribute: 'text', suggestedDataType: 'rating' };
  }
  if (badgeLabel === 'Phone') {
    return { suggestedName: 'Phone', suggestedAttribute: 'text', suggestedDataType: 'phone' };
  }
  const cleanBadge =
    badgeLabel && !['DIV', 'SPAN', 'P', 'LI'].includes(badgeLabel.toUpperCase())
      ? badgeLabel
      : 'Extra Field';
  return {
    suggestedName: cleanBadge,
    suggestedAttribute: 'text',
    suggestedDataType: 'text'
  };
}

/**
 * Evaluates a clicked element in either Single Element or Repeating Group mode without
 * requiring pointer events (useful for both interactive clicks and unit tests).
 */
export function buildPickerSelectionResult(
  el: Element,
  mode: SelectorPickMode,
  granularity: PickerGranularity,
  explicitContainer?: Element | null,
  explicitRowSelector?: string,
  targetTableId?: string
): PickerSelectionDetails {
  const badgeLabel = classifyElementBadge(el);
  const sampleText = normalizeWhitespace(el.textContent ?? '').slice(0, 160);
  const tagName = el.tagName.toLowerCase();
  const attributes = collectElementAttributes(el);
  const doc = el.ownerDocument ?? document;
  const fieldHints = inferPickedFieldHints(el, badgeLabel, sampleText);

  // When picking directly into an existing table's rows, compute relative selector against the row card
  if (explicitRowSelector) {
    const scopeRoot: ParentNode = explicitContainer ?? doc;
    let allRows = safeQuerySelectorAll(scopeRoot, explicitRowSelector);
    if (allRows.length === 0 && scopeRoot !== doc) {
      allRows = safeQuerySelectorAll(doc, explicitRowSelector);
    }
    const matchedRow = allRows.find((r) => r === el || r.contains(el));
    if (matchedRow) {
      const rel =
        matchedRow === el
          ? ':scope'
          : stripNthOfType(generateRelativeSelector(el, matchedRow)) ||
            generateRelativeSelector(el, matchedRow);
      const matchedSiblingEls =
        rel === ':scope'
          ? allRows
          : allRows
              .map((r) => safeQuerySelector(r, rel))
              .filter((hit): hit is Element => hit !== null);
      const fullSel = rel === ':scope' ? explicitRowSelector : `${explicitRowSelector} ${rel}`;
      return {
        mode,
        selector: fullSel,
        matchedCount: Math.max(1, matchedSiblingEls.length),
        sampleText,
        tagName,
        attributes,
        granularity: 'repeating',
        containerSelector: explicitRowSelector,
        relativeSelector: rel,
        badgeLabel,
        targetTableId,
        ...fieldHints,
        explanation: `Learned field "${fieldHints.suggestedName}" across ${matchedSiblingEls.length} row(s) (${rel}).`
      };
    }
  }

  if (granularity === 'single') {
    const uniqueSelector = generateUniqueSelector(el);
    const containerEl = explicitContainer ?? el.parentElement;
    const containerSelector = containerEl ? generateUniqueSelector(containerEl) : 'body';
    const relativeSelector =
      containerEl && containerEl.contains(el)
        ? generateRelativeSelector(el, containerEl)
        : uniqueSelector;

    return {
      mode,
      selector: uniqueSelector,
      matchedCount: 1,
      sampleText,
      tagName,
      attributes,
      granularity,
      containerSelector,
      relativeSelector,
      badgeLabel,
      targetTableId,
      ...fieldHints,
      explanation: `Selected 1 specific ${badgeLabel} element (${uniqueSelector}).`
    };
  }

  const generalized = generalizeRepeatingSelector(el, explicitContainer);
  const matchedCount = generalized.matchedElements.length;
  const explanation =
    matchedCount > 1
      ? `Matched ${matchedCount} repeating ${badgeLabel} elements using pattern "${generalized.selector}".`
      : `Selected ${badgeLabel} element (${generalized.selector}); no repeating siblings detected.`;

  return {
    mode,
    selector: generalized.selector,
    matchedCount,
    sampleText,
    tagName,
    attributes,
    granularity,
    containerSelector: generalized.containerSelector,
    relativeSelector: generalized.relativeSelector,
    badgeLabel,
    targetTableId,
    ...fieldHints,
    explanation
  };
}

function asElement(target: EventTarget | null): Element | null {
  if (
    target &&
    typeof target === 'object' &&
    'nodeType' in target &&
    (target as Node).nodeType === 1
  ) {
    return target as Element;
  }
  return null;
}

/**
 * Starts the interactive webpage element picker with live hover outlines,
 * floating HUD (Single Element vs Repeating Group + Exit Selection), and sibling matching.
 */
export function startElementPicker(
  doc: Document,
  options: ElementPickerOptions,
  callbacks: ElementPickerCallbacks = {}
): ActivePickerHandle {
  stopElementPicker(doc);

  let granularity: PickerGranularity =
    options.initialGranularity ??
    (options.mode === 'row' || options.mode === 'field' ? 'repeating' : 'single');

  const explicitContainer = options.containerSelector
    ? safeQuerySelector(doc, options.containerSelector)
    : null;

  let lastHovered: Element | null = null;

  const hudLabel = options.targetTableId
    ? 'Click missing detail inside any row'
    : undefined;

  const updateHud = (): void => {
    renderPickerHud(
      granularity,
      doc,
      {
        onExit: () => {
          stopElementPicker(doc);
          callbacks.onCancel?.();
        },
        onGranularityChange: (nextMode) => {
          granularity = nextMode;
          updateHud();
          callbacks.onGranularityChange?.(nextMode);
        }
      },
      hudLabel
    );
  };

  updateHud();

  const onMouseMove = (event: MouseEvent): void => {
    if (isOverlayEventTarget(event.target, doc)) {
      return;
    }
    const target = asElement(event.target);
    if (!target || target === doc.documentElement || target === doc.body) {
      updatePickerHoverOverlay(null, '', doc);
      lastHovered = null;
      return;
    }
    if (target === lastHovered) return;
    lastHovered = target;
    const badge = classifyElementBadge(target);
    const label =
      granularity === 'repeating' ? `${badge} · Repeating` : `${badge} · Single`;
    updatePickerHoverOverlay(target, label, doc);
  };

  const onClick = (event: MouseEvent): void => {
    if (isOverlayEventTarget(event.target, doc)) {
      return;
    }
    const target = asElement(event.target);
    if (!target) return;

    event.preventDefault();
    event.stopPropagation();

    const result = buildPickerSelectionResult(
      target,
      options.mode,
      granularity,
      explicitContainer,
      options.rowSelector,
      options.targetTableId
    );

    if (granularity === 'repeating') {
      const matched = safeQuerySelectorAll(doc, result.selector);
      highlightPickerSiblings(matched, doc);
    } else {
      highlightPickerSiblings([target], doc);
    }

    callbacks.onSelect?.(result);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      stopElementPicker(doc);
      callbacks.onCancel?.();
    }
  };

  doc.addEventListener('mousemove', onMouseMove, true);
  doc.addEventListener('click', onClick, true);
  doc.addEventListener('keydown', onKeyDown, true);

  const handle: ActivePickerHandle = {
    stop: () => {
      doc.removeEventListener('mousemove', onMouseMove, true);
      doc.removeEventListener('click', onClick, true);
      doc.removeEventListener('keydown', onKeyDown, true);
      clearOverlays(doc);
      activePickers.delete(doc);
    },
    setGranularity: (nextMode) => {
      granularity = nextMode;
      updateHud();
    },
    getGranularity: () => granularity
  };

  activePickers.set(doc, handle);
  return handle;
}

/**
 * Stops any active element picker session and clears overlays on the given document.
 */
export function stopElementPicker(doc: Document = document): void {
  const existing = activePickers.get(doc);
  if (existing) {
    existing.stop();
  } else {
    clearOverlays(doc);
  }
}
