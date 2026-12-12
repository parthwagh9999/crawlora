import type {
  ContainerRegion,
  DetectedTable,
  FieldDataType,
  FieldExtractAttribute,
  FieldSchema,
  PageInspectionResult,
  PaginationMode,
  PaginationStrategy,
  StructuredDataBlock
} from '@/types';
import {
  computeBoundingBox,
  generateRelativeSelector,
  generateUniqueSelector,
  getContainerRegion,
  isElementVisible,
  isScrollableElement,
  normalizeWhitespace,
  safeQuerySelector,
  safeQuerySelectorAll,
  slugifyKey
} from '@/utils/dom-utils';
import {
  findTables,
  getConfidenceLevel,
  inferFieldDataType,
  type AnalyzedTable
} from '@/engine/table-finder';
import {
  extractWithWorkflow,
  matchBuiltInWorkflows,
  toFieldSchemas
} from '@/workflows';
import {
  detectAccessGates,
  extractStructuredData,
  extractUnstructuredEntities,
  validateStructuredDataAgainstDom,
  type AccessGateDetection,
  type StructuredDataValidation,
  type UnstructuredEntitiesResult
} from '@/engine/detector/structured-data';

export type WebsiteCategory =
  | 'e-commerce'
  | 'directory'
  | 'job-portal'
  | 'real-estate'
  | 'review'
  | 'search'
  | 'news'
  | 'table-portal'
  | 'general';

export type PageLayoutType =
  | 'table'
  | 'product-listing'
  | 'business-listing'
  | 'search-result'
  | 'directory'
  | 'article'
  | 'detail'
  | 'unknown';

export type FieldCandidateRole =
  | 'name'
  | 'price'
  | 'rating'
  | 'reviews'
  | 'url'
  | 'image'
  | 'address'
  | 'phone'
  | 'email'
  | 'date'
  | 'description';

export interface RepeatingGroup {
  id: string;
  label: string;
  containerSelector: string;
  itemSelector: string;
  itemCount: number;
  region: ContainerRegion;
  fields: FieldSchema[];
  sampleRecords: Record<string, string>[];
  confidence: number;
}

export interface ExpandableSectionInfo {
  selector: string;
  count: number;
  kind: 'details' | 'aria-expanded' | 'accordion' | 'detail-row';
}

export interface PaginationSignals {
  strategy: PaginationStrategy | null;
  mode: PaginationMode;
  nextSelector?: string;
  loadMoreSelector?: string;
  numberedSelector?: string;
  scrollContainerSelector?: string;
  summary: string;
}

export interface InspectPageOptions {
  url?: string;
  includeHidden?: boolean;
  maxPreviewRows?: number;
  maxDomNodesBudget?: number;
}

export interface ExtendedPageInspectionResult extends PageInspectionResult {
  category: WebsiteCategory;
  layoutType: PageLayoutType;
  repeatingGroups: RepeatingGroup[];
  fieldCandidates: FieldCandidateRole[];
  expandableSections: ExpandableSectionInfo[];
  paginationSignals: PaginationSignals;
  unstructuredEntities: UnstructuredEntitiesResult;
  structuredDataValidation: StructuredDataValidation[];
  accessGates: AccessGateDetection;
  isPartialInspection: boolean;
  explanationBullets: string[];
  analyzedTables: AnalyzedTable[];
}

const PRICE_TEXT_RE = /(?:[$€£¥₹]|USD|EUR|GBP)\s?\d/;
const RATING_TEXT_RE = /\b\d(?:\.\d)?\s*(?:\/\s*5|out of 5|stars?)\b/i;
const REVIEW_COUNT_RE = /\b\d[\d,]*\s*reviews?\b/i;
const PHONE_TEXT_RE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]?\d{3,4}[\s.-]?\d{3,4}/;
const EMAIL_TEXT_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const DATE_TEXT_RE =
  /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4})\b/i;

function extractDomain(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'file:') {
      return 'local-file';
    }
    return parsed.hostname.replace(/^www\./i, '') || 'unknown';
  } catch {
    return 'unknown';
  }
}

function buildResilientControlSelector(el: Element, doc: Document): string {
  const rel = el.getAttribute('rel');
  if (rel === 'next') {
    const semanticRel = 'a[rel="next"], button[rel="next"]';
    if (safeQuerySelectorAll(doc, semanticRel).length === 1) {
      return semanticRel;
    }
  }

  const tag = el.tagName.toLowerCase();
  const id = el.getAttribute('id')?.trim();
  if (id && !/^\d/.test(id) && !id.includes(':')) {
    const idSel = `#${id.replace(/([^\w-])/g, '\\$1')}`;
    if (safeQuerySelectorAll(doc, idSel).length === 1) {
      return idSel;
    }
  }

  const aria = el.getAttribute('aria-label')?.trim();
  if (aria) {
    const escapedAria = aria.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const ariaSel = `${tag}[aria-label="${escapedAria}"]`;
    if (safeQuerySelectorAll(doc, ariaSel).length === 1) {
      return ariaSel;
    }
  }

  for (const cls of Array.from(el.classList)) {
    if (/^(active|selected|disabled|btn|button|link)$/i.test(cls)) continue;
    const clsSel = `${tag}.${cls.replace(/([^\w-])/g, '\\$1')}`;
    if (safeQuerySelectorAll(doc, clsSel).length === 1) {
      return clsSel;
    }
  }

  const parent = el.parentElement;
  if (parent) {
    const pTag = parent.tagName.toLowerCase();
    for (const pCls of Array.from(parent.classList)) {
      if (/^(active|selected|disabled|item|row)$/i.test(pCls)) continue;
      const parentChildSel = `${pTag}.${pCls.replace(/([^\w-])/g, '\\$1')} > ${tag}`;
      if (safeQuerySelectorAll(doc, parentChildSel).length === 1) {
        return parentChildSel;
      }
    }
  }

  return generateUniqueSelector(el);
}

/**
 * Detects pagination links, buttons, numbered pagers, and scrollable feeds.
 */
export function detectPaginationSignals(doc: Document): PaginationSignals {
  // Check numbered pagination containers first if explicitly marked as .numbered-pagination
  const explicitNumbered = safeQuerySelector(doc, '.numbered-pagination');
  if (explicitNumbered && isElementVisible(explicitNumbered)) {
    const links = safeQuerySelectorAll(explicitNumbered, 'a[href], button');
    const numericLinks = links.filter((l) => /^\d+$/.test(normalizeWhitespace(l.textContent ?? '')));
    if (numericLinks.length >= 2) {
      const selector = generateUniqueSelector(explicitNumbered);
      const innerNext = safeQuerySelector(explicitNumbered, 'a[rel="next"], button[rel="next"]');
      return {
        strategy: {
          mode: 'numbered-links',
          selector: `${selector} a, ${selector} button`,
          maxPages: 10,
          delayMs: 600,
          stopOnDuplicateBatch: true,
          confidence: 86
        },
        mode: 'numbered-links',
        numberedSelector: selector,
        nextSelector: innerNext ? buildResilientControlSelector(innerNext, doc) : undefined,
        summary: `Numbered pagination detected (${numericLinks.length} page links)`
      };
    }
  }

  // 1. <link rel="next"> or <a rel="next">
  const relNext = safeQuerySelector(doc, 'a[rel="next"], button[rel="next"]');
  if (relNext && isElementVisible(relNext)) {
    const selector = buildResilientControlSelector(relNext, doc);
    return {
      strategy: {
        mode: 'next-button',
        selector,
        maxPages: 10,
        delayMs: 600,
        stopOnDuplicateBatch: true,
        confidence: 92
      },
      mode: 'next-button',
      nextSelector: selector,
      summary: `Next link detected (${selector})`
    };
  }

  // 2. Explicit Load More / Show More controls
  const clickableControls = safeQuerySelectorAll(
    doc,
    'button, a, [role="button"]'
  ).filter((el) => isElementVisible(el) && !el.hasAttribute('disabled') && !el.classList.contains('disabled'));

  for (const el of clickableControls) {
    const label = normalizeWhitespace(
      `${el.textContent ?? ''} ${el.getAttribute('aria-label') ?? ''}`
    ).toLowerCase();
    if (/^(load more|show more|more results|view more)(\b|\s|\()/i.test(label) || /\bload more\b/i.test(label)) {
      const selector = buildResilientControlSelector(el, doc);
      return {
        strategy: {
          mode: 'load-more',
          selector,
          maxPages: 10,
          delayMs: 600,
          stopOnDuplicateBatch: true,
          confidence: 88
        },
        mode: 'load-more',
        loadMoreSelector: selector,
        summary: `Load More button detected ("${normalizeWhitespace(el.textContent ?? 'Load More')}")`
      };
    }
  }

  // 3. Next button by aria-label or text
  for (const el of clickableControls) {
    const aria = normalizeWhitespace(el.getAttribute('aria-label') ?? '').toLowerCase();
    const text = normalizeWhitespace(el.textContent ?? '').toLowerCase();
    if (
      /^(next|next page|older|→|›|»)$/i.test(text) ||
      /^next(\s+page)?$/i.test(aria) ||
      /\bnext\s*(page|›|»|→)\b/i.test(text)
    ) {
      const selector = buildResilientControlSelector(el, doc);
      return {
        strategy: {
          mode: 'next-button',
          selector,
          maxPages: 10,
          delayMs: 600,
          stopOnDuplicateBatch: true,
          confidence: 86
        },
        mode: 'next-button',
        nextSelector: selector,
        summary: `Next button detected ("${normalizeWhitespace(el.textContent ?? aria)}")`
      };
    }
  }

  // 4. Numbered pagination containers
  const pagerContainers = safeQuerySelectorAll(
    doc,
    '.pagination, .numbered-pagination, nav[aria-label*="pagination" i], [role="navigation"]'
  ).filter((el) => isElementVisible(el));

  for (const pager of pagerContainers) {
    const links = safeQuerySelectorAll(pager, 'a[href], button');
    const numericLinks = links.filter((l) => /^\d+$/.test(normalizeWhitespace(l.textContent ?? '')));
    if (numericLinks.length >= 2) {
      const selector = generateUniqueSelector(pager);
      return {
        strategy: {
          mode: 'numbered-links',
          selector: `${selector} a, ${selector} button`,
          maxPages: 10,
          delayMs: 600,
          stopOnDuplicateBatch: true,
          confidence: 80
        },
        mode: 'numbered-links',
        numberedSelector: selector,
        summary: `Numbered pagination detected (${numericLinks.length} page links)`
      };
    }
  }

  // 5. Inner scrollable feed container vs document infinite scroll hints
  const scrollableFeeds = safeQuerySelectorAll(
    doc,
    '.feed-container, .inner-scroll, [data-infinite-scroll], [class*="feed"]'
  ).filter((el) => isElementVisible(el) && isScrollableElement(el));

  if (scrollableFeeds.length > 0) {
    const feedEl = scrollableFeeds[0]!;
    const selector = generateUniqueSelector(feedEl);
    return {
      strategy: {
        mode: 'inner-scroll',
        scrollContainerSelector: selector,
        maxPages: 10,
        delayMs: 700,
        scrollStepPx: 500,
        stopOnDuplicateBatch: true,
        confidence: 76
      },
      mode: 'inner-scroll',
      scrollContainerSelector: selector,
      summary: `Scrollable feed container detected (${selector})`
    };
  }

  // Check if page has explicit infinite-scroll cues
  const hasInfiniteHints =
    safeQuerySelector(
      doc,
      '[data-infinite-scroll], [class*="infinite-scroll"], #feed-stats, #end-of-feed'
    ) !== null;
  if (hasInfiniteHints) {
    return {
      strategy: {
        mode: 'infinite-scroll',
        maxPages: 10,
        delayMs: 700,
        scrollStepPx: 650,
        stopOnDuplicateBatch: true,
        confidence: 70
      },
      mode: 'infinite-scroll',
      summary: 'Infinite scroll feed signals detected'
    };
  }

  return {
    strategy: null,
    mode: 'none',
    summary: 'Single view (no pagination controls detected)'
  };
}

/**
 * Detects collapsible/expandable sections, accordions, and detail toggles.
 */
export function detectExpandableSections(doc: Document): ExpandableSectionInfo[] {
  const sections: ExpandableSectionInfo[] = [];

  const detailsEls = safeQuerySelectorAll(doc, 'details');
  if (detailsEls.length > 0) {
    sections.push({
      selector: 'details > summary',
      count: detailsEls.length,
      kind: 'details'
    });
  }

  const detailRowBtns = safeQuerySelectorAll(
    doc,
    '.toggle-detail-btn, .accordion-toggle, [data-toggle="collapse"]'
  );
  if (detailRowBtns.length > 0) {
    const first = detailRowBtns[0]!;
    const cls = first.classList[0];
    sections.push({
      selector: cls ? `.${cls}` : generateUniqueSelector(first),
      count: detailRowBtns.length,
      kind: first.classList.contains('toggle-detail-btn') ? 'detail-row' : 'accordion'
    });
  } else {
    const ariaExpanded = safeQuerySelectorAll(doc, '[aria-expanded]');
    if (ariaExpanded.length > 0) {
      sections.push({
        selector: '[aria-expanded]',
        count: ariaExpanded.length,
        kind: 'aria-expanded'
      });
    }
  }

  return sections;
}

function getItemSignature(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const classes = Array.from(el.classList)
    .filter((c) => !/^(active|selected|first|last|odd|even|open|hidden|spa-item)$/i.test(c))
    .slice(0, 2)
    .sort()
    .join('.');
  return classes ? `${tag}.${classes}` : tag;
}

function inferFieldRoleAndMeta(
  el: Element,
  itemRoot: Element,
  usedKeys: Set<string>,
  idx: number
): FieldSchema | null {
  const itemprop = el.getAttribute('itemprop')?.trim();
  const cls = el.className.toLowerCase();
  const tag = el.tagName.toLowerCase();
  const text = normalizeWhitespace(el.textContent ?? '');

  let keyBase = '';
  let name = '';
  let dataType: FieldDataType = 'text';
  let attribute: FieldExtractAttribute = 'text';

  if (tag === 'img') {
    keyBase = 'image';
    name = 'Image';
    dataType = 'image';
    attribute = 'src';
  } else if (itemprop) {
    keyBase = slugifyKey(itemprop);
    name = itemprop.charAt(0).toUpperCase() + itemprop.slice(1);
    if (tag === 'a') {
      attribute = 'text';
    }
  } else if (tag === 'a' && el.hasAttribute('href') && !el.closest('h1, h2, h3, h4')) {
    keyBase = 'url';
    name = 'URL';
    dataType = 'url';
    attribute = 'href';
  } else if (/price|salary|cost|amount/.test(cls) || PRICE_TEXT_RE.test(text)) {
    keyBase = /was|old|orig/.test(cls) ? 'original_price' : 'price';
    name = /was|old|orig/.test(cls) ? 'Original Price' : 'Price';
    dataType = 'currency';
  } else if (/rating|star|score/.test(cls) || RATING_TEXT_RE.test(text)) {
    keyBase = 'rating';
    name = 'Rating';
    dataType = 'rating';
  } else if (/review/.test(cls) || REVIEW_COUNT_RE.test(text)) {
    keyBase = 'reviews';
    name = 'Reviews';
    dataType = 'text';
  } else if (/address|location/.test(cls)) {
    keyBase = 'address';
    name = 'Address';
  } else if (/phone|tel/.test(cls) || (PHONE_TEXT_RE.test(text) && !DATE_TEXT_RE.test(text))) {
    keyBase = 'phone';
    name = 'Phone';
    dataType = 'phone';
  } else if (/email|mail/.test(cls) || EMAIL_TEXT_RE.test(text)) {
    keyBase = 'email';
    name = 'Email';
    dataType = 'email';
  } else if (/date|time|posted/.test(cls) || tag === 'time' || DATE_TEXT_RE.test(text)) {
    keyBase = 'date';
    name = 'Date';
    dataType = 'date';
  } else if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || /title|name/.test(cls)) {
    keyBase = 'name';
    name = 'Name';
  } else if (/desc|summary|note|company|category/.test(cls)) {
    keyBase = slugifyKey(
      /company/.test(cls) ? 'company' : /category/.test(cls) ? 'category' : 'description'
    );
    name = keyBase.charAt(0).toUpperCase() + keyBase.slice(1);
  } else if (text.length > 0) {
    keyBase = `field_${idx + 1}`;
    name = `Field ${idx + 1}`;
  } else {
    return null;
  }

  let key = keyBase;
  let finalName = name;
  let suffix = 2;
  while (usedKeys.has(key)) {
    key = `${keyBase}_${suffix}`;
    finalName = `${name} ${suffix}`;
    suffix += 1;
  }
  usedKeys.add(key);

  const selector = generateRelativeSelector(el, itemRoot);
  return {
    id: `rg_field_${key}`,
    name: finalName,
    key,
    selector,
    attribute,
    dataType,
    sampleValues: [],
    confidence: 0.85,
    nullable: true,
    enabled: true
  };
}

function inferRepeatingItemFields(
  items: Element[],
  maxSamples = 5
): { fields: FieldSchema[]; sampleRecords: Record<string, string>[] } {
  const sampleItems = items.slice(0, maxSamples);
  const firstItem = sampleItems[0]!;
  const usedKeys = new Set<string>();
  const fields: FieldSchema[] = [];

  const candidateNodes = safeQuerySelectorAll(
    firstItem,
    '[itemprop], h1, h2, h3, h4, img, time, [class*="price"], [class*="salary"], [class*="rating"], [class*="review"], [class*="address"], [class*="phone"], [class*="category"], [class*="company"], [class*="desc"], [class*="note"], a[href]'
  ).filter((node) => {
    // Avoid selecting an inner <a> inside a heading that we already capture, except also add URL field
    if (node.tagName.toLowerCase() === 'a') return true;
    return isElementVisible(node) || node.tagName.toLowerCase() === 'img';
  });

  // Deduplicate candidate elements that wrap the exact same element or identical nested role text
  const seenSelectors = new Set<string>();
  const seenRoleTextPairs = new Set<string>();
  const acceptedNodes: Element[] = [];
  for (let i = 0; i < candidateNodes.length; i += 1) {
    const node = candidateNodes[i]!;
    const nodeText = normalizeWhitespace(node.textContent ?? '');
    const isDuplicateChildText =
      node.tagName.toLowerCase() !== 'a' &&
      node.tagName.toLowerCase() !== 'img' &&
      nodeText.length > 0 &&
      acceptedNodes.some((prev) => {
        if (!prev.contains(node)) return false;
        const prevText = normalizeWhitespace(prev.textContent ?? '');
        return prevText === nodeText;
      });
    if (isDuplicateChildText) {
      continue;
    }

    const field = inferFieldRoleAndMeta(node, firstItem, usedKeys, fields.length);
    if (!field || seenSelectors.has(field.selector)) {
      continue;
    }

    const pairSig = `${field.attribute}::${field.dataType}::${nodeText.toLowerCase()}`;
    if (field.attribute !== 'href' && field.attribute !== 'src' && nodeText && seenRoleTextPairs.has(pairSig)) {
      continue;
    }
    if (nodeText) {
      seenRoleTextPairs.add(pairSig);
    }

    seenSelectors.add(field.selector);
    acceptedNodes.push(node);
    fields.push(field);

    // If heading contains a link, also offer a companion URL field if not yet added
    if (
      (node.tagName.toLowerCase() === 'h2' || node.tagName.toLowerCase() === 'h3') &&
      !usedKeys.has('url')
    ) {
      const innerLink = safeQuerySelector(node, 'a[href]');
      if (innerLink) {
        usedKeys.add('url');
        fields.push({
          id: 'rg_field_url',
          name: 'URL',
          key: 'url',
          selector: generateRelativeSelector(innerLink, firstItem),
          attribute: 'href',
          dataType: 'url',
          sampleValues: [],
          confidence: 0.88,
          nullable: true,
          enabled: true
        });
      }
    }
  }

  // Fallback if card has plain text blocks
  if (fields.length === 0) {
    fields.push({
      id: 'rg_field_text',
      name: 'Text',
      key: 'text',
      selector: ':scope',
      attribute: 'text',
      dataType: 'text',
      sampleValues: [],
      confidence: 0.7,
      nullable: false,
      enabled: true
    });
  }

  // Populate sampleValues & sampleRecords across first few items
  const sampleRecords: Record<string, string>[] = [];
  for (const item of sampleItems) {
    const record: Record<string, string> = {};
    for (const field of fields) {
      const target =
        field.selector === ':scope'
          ? item
          : safeQuerySelector(item, field.selector);
      let val = '';
      if (target) {
        if (field.attribute === 'href') {
          val = target.getAttribute('href') ?? '';
        } else if (field.attribute === 'src') {
          val =
            target.getAttribute('data-src') ||
            target.getAttribute('data-lazy-src') ||
            target.getAttribute('src') ||
            '';
        } else {
          val = normalizeWhitespace(target.textContent ?? '');
        }
      }
      record[field.key] = val;
      if (val && field.sampleValues.length < 5) {
        field.sampleValues.push(val);
      }
    }
    sampleRecords.push(record);
  }

  // Refine data types based on gathered sample values
  for (const field of fields) {
    if (field.attribute !== 'src' && field.attribute !== 'href') {
      const inferred = inferFieldDataType(field.sampleValues);
      if (inferred !== 'text') {
        field.dataType = inferred;
      }
    }
  }

  return { fields, sampleRecords };
}

/**
 * Detects repeating card lists and structured sibling item groups (excluding standard tables).
 */
export function detectRepeatingGroups(doc: Document): RepeatingGroup[] {
  const groups: RepeatingGroup[] = [];
  const allContainers = safeQuerySelectorAll(doc, 'main, section, div, ul, ol');
  const candidates: Element[] = [];
  for (const el of allContainers) {
    if (el.children.length < 3) continue;
    if (
      el.classList.contains('css-grid-table') ||
      el.classList.contains('flex-table') ||
      el.classList.contains('pagination') ||
      el.classList.contains('numbered-pagination')
    ) {
      continue;
    }
    if (el.closest('table, [role="table"], [role="grid"], nav, header, footer')) {
      continue;
    }
    if (!isElementVisible(el)) continue;
    candidates.push(el);
    if (candidates.length >= 450) break;
  }

  const seenContainers = new Set<Element>();

  for (const container of candidates) {
    if (seenContainers.has(container)) continue;

    const children = Array.from(container.children).filter(
      (c) =>
        isElementVisible(c) &&
        !['SCRIPT', 'STYLE', 'TEMPLATE'].includes(c.tagName)
    );
    if (children.length < 3) continue;

    // Group direct children by tag+class signature
    const buckets = new Map<string, Element[]>();
    for (const child of children) {
      const sig = getItemSignature(child);
      const list = buckets.get(sig) ?? [];
      list.push(child);
      buckets.set(sig, list);
    }

    let bestSig = '';
    let bestItems: Element[] = [];
    for (const [sig, list] of buckets.entries()) {
      if (list.length > bestItems.length) {
        bestSig = sig;
        bestItems = list;
      }
    }

    if (bestItems.length < 3) continue;

    // Skip trivial link lists (e.g. nav menus) or outer page section wrappers
    const firstItem = bestItems[0]!;
    if (firstItem.querySelector('table, [role="table"]')) continue;
    const avgTextLen =
      bestItems.slice(0, 5).reduce((s, el) => s + normalizeWhitespace(el.textContent ?? '').length, 0) /
      Math.min(5, bestItems.length);
    if (avgTextLen < 12) continue;

    // Require at least 2 sub-elements inside items to distinguish real cards/listings from flat <p> tags
    if (firstItem.querySelectorAll('*').length < 2 && firstItem.tagName.toLowerCase() !== 'li') {
      continue;
    }

    seenContainers.add(container);
    const containerSelector = generateUniqueSelector(container);
    const firstClass = Array.from(firstItem.classList)[0];
    const itemSelector = firstClass
      ? `${containerSelector} > ${firstItem.tagName.toLowerCase()}.${firstClass}`
      : `${containerSelector} > ${firstItem.tagName.toLowerCase()}`;

    const { fields, sampleRecords } = inferRepeatingItemFields(bestItems);
    const region = isScrollableElement(container)
      ? 'scrollable'
      : getContainerRegion(container);

    let confidence = 65;
    if (region === 'main' || region === 'scrollable') confidence += 15;
    if (bestItems.length >= 6) confidence += 8;
    if (fields.length >= 3) confidence += 8;
    if (region === 'sidebar' || region === 'footer') confidence -= 20;
    confidence = Math.max(10, Math.min(98, confidence));

    const label =
      container.getAttribute('aria-label') ||
      `Repeating Group (${bestSig || firstItem.tagName.toLowerCase()})`;

    groups.push({
      id: `group_${groups.length + 1}_${slugifyKey(container.id || label, 'list')}`,
      label,
      containerSelector,
      itemSelector,
      itemCount: bestItems.length,
      region,
      fields,
      sampleRecords,
      confidence
    });
  }

  groups.sort((a, b) => b.confidence * b.itemCount - a.confidence * a.itemCount);
  return groups;
}

function classifyCategoryAndLayout(params: {
  url: string;
  title: string;
  doc: Document;
  tables: AnalyzedTable[];
  repeatingGroups: RepeatingGroup[];
  structuredData: StructuredDataBlock[];
  entities: UnstructuredEntitiesResult;
}): { category: WebsiteCategory; layoutType: PageLayoutType } {
  const lowerAll = `${params.url} ${params.title} ${normalizeWhitespace(params.doc.body?.textContent ?? '').slice(0, 1500)}`.toLowerCase();
  const schemaTypes = params.structuredData
    .map((b) => (b.schemaType ?? '').toLowerCase())
    .join(' ');

  let category: WebsiteCategory = 'general';
  if (
    schemaTypes.includes('product') ||
    schemaTypes.includes('itemlist') ||
    safeQuerySelector(params.doc, '.product-card, .product-grid') !== null ||
    /\b(add to cart|shop|ecommerce|techmart|catalog)\b/.test(lowerAll)
  ) {
    category = 'e-commerce';
  } else if (
    schemaTypes.includes('jobposting') ||
    safeQuerySelector(params.doc, '.job-card') !== null ||
    /\b(jobs?|salary|remote|apply now|careers)\b/.test(lowerAll)
  ) {
    category = 'job-portal';
  } else if (
    schemaTypes.includes('localbusiness') ||
    schemaTypes.includes('restaurant') ||
    safeQuerySelector(params.doc, '.listing-card') !== null ||
    /\b(directory|restaurant|listings|yelp|tripadvisor)\b/.test(lowerAll)
  ) {
    category = 'directory';
  } else if (
    schemaTypes.includes('realestatelisting') ||
    /\b(real estate|bedrooms|bathrooms|sqft|for sale|for rent)\b/.test(lowerAll)
  ) {
    category = 'real-estate';
  } else if (schemaTypes.includes('review') || /\breviews?\b/.test(lowerAll)) {
    category = 'review';
  } else if (/\bsearch results?\b|\?q=|\?query=/.test(lowerAll)) {
    category = 'search';
  } else if (schemaTypes.includes('article') || schemaTypes.includes('newsarticle')) {
    category = 'news';
  } else if (params.tables.length >= 2) {
    category = 'table-portal';
  }

  let layoutType: PageLayoutType = 'unknown';
  if (params.tables.length > 0 && params.repeatingGroups.length === 0) {
    layoutType = 'table';
  } else if (category === 'e-commerce' && params.repeatingGroups.length > 0) {
    layoutType = 'product-listing';
  } else if (category === 'directory' && params.repeatingGroups.length > 0) {
    layoutType = 'business-listing';
  } else if (category === 'search') {
    layoutType = 'search-result';
  } else if (params.repeatingGroups.length > 0) {
    layoutType = category === 'job-portal' ? 'directory' : 'directory';
  } else if (params.tables.length > 0) {
    layoutType = 'table';
  } else if (safeQuerySelector(params.doc, 'article') !== null) {
    layoutType = 'article';
  } else if (params.entities.headings.length > 0) {
    layoutType = 'detail';
  }

  return { category, layoutType };
}

function collectFieldCandidates(
  tables: AnalyzedTable[],
  groups: RepeatingGroup[],
  entities: UnstructuredEntitiesResult
): FieldCandidateRole[] {
  const roles = new Set<FieldCandidateRole>();
  const allFields = [
    ...tables.flatMap((t) => t.fields),
    ...groups.flatMap((g) => g.fields)
  ];

  for (const field of allFields) {
    const k = field.key.toLowerCase();
    if (/name|title|product|org|company/.test(k)) roles.add('name');
    if (field.dataType === 'currency' || /price|salary|amount|spend/.test(k)) roles.add('price');
    if (field.dataType === 'rating' || /rating/.test(k)) roles.add('rating');
    if (/review/.test(k)) roles.add('reviews');
    if (field.dataType === 'url' || /url|link/.test(k)) roles.add('url');
    if (field.dataType === 'image' || /image|thumb|img/.test(k)) roles.add('image');
    if (/address|location/.test(k)) roles.add('address');
    if (field.dataType === 'phone' || /phone|tel/.test(k)) roles.add('phone');
    if (field.dataType === 'email' || /email/.test(k)) roles.add('email');
    if (field.dataType === 'date' || /date|issued|posted/.test(k)) roles.add('date');
    if (/desc|note|summary/.test(k)) roles.add('description');
  }

  if (entities.prices.length > 0) roles.add('price');
  if (entities.ratings.length > 0) roles.add('rating');
  if (entities.phones.length > 0) roles.add('phone');
  if (entities.emails.length > 0) roles.add('email');
  if (entities.dates.length > 0) roles.add('date');
  if (entities.links.length > 0) roles.add('url');
  if (entities.images.length > 0) roles.add('image');

  return Array.from(roles);
}

function convertGroupToDetectedTable(
  group: RepeatingGroup,
  doc: Document,
  paginationSignals: PaginationSignals
): AnalyzedTable {
  const containerEl = safeQuerySelector(doc, group.containerSelector);
  const sourceKind =
    group.fields.some((f) => f.key === 'image' || f.key === 'price' || f.key === 'rating')
      ? 'card-list'
      : 'repeating-list';

  return {
    id: group.id,
    label: group.label,
    sourceKind,
    region: group.region,
    selector: group.containerSelector,
    rowSelector: group.itemSelector,
    rowCount: group.itemCount,
    columnCount: group.fields.length,
    hasHeaders: false,
    hasColspanOrRowspan: false,
    isScrollable: group.region === 'scrollable',
    scrollContainerSelector:
      group.region === 'scrollable' ? group.containerSelector : undefined,
    confidence: group.confidence,
    confidenceLevel: getConfidenceLevel(group.confidence),
    boundingBox: containerEl ? computeBoundingBox(containerEl) : undefined,
    fields: group.fields,
    previewRows: group.sampleRecords,
    paginationHint: paginationSignals.strategy ?? undefined,
    emptyCellCount: 0,
    duplicateRowCount: 0,
    hiddenColumnCount: 0,
    hiddenColumns: [],
    nestedLinkCount: group.fields.some((f) => f.dataType === 'url') ? group.itemCount : 0,
    embeddedImageCount: group.fields.some((f) => f.dataType === 'image') ? group.itemCount : 0,
    hasExpandableRows: false,
    paginationStatus: paginationSignals.summary
  };
}

/**
 * Runs full Stage 1-5 page inspection on the provided Document without modifying page DOM.
 */
export function inspectPage(
  doc: Document,
  options: InspectPageOptions = {}
): ExtendedPageInspectionResult {
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const warnings: string[] = [];

  const url = options.url ?? doc.location?.href ?? doc.baseURI ?? '';
  const title = normalizeWhitespace(doc.title ?? '');
  const domain = extractDomain(url);
  const totalDomNodes = doc.getElementsByTagName('*').length;

  const accessGates = detectAccessGates(doc);
  warnings.push(...accessGates.warnings);

  const paginationSignals = detectPaginationSignals(doc);
  const expandableSections = detectExpandableSections(doc);
  const structuredData = extractStructuredData(doc, warnings);
  const structuredDataValidation = validateStructuredDataAgainstDom(
    structuredData,
    doc
  );
  const entities = extractUnstructuredEntities(doc, 80);

  const maxPreviewRows = options.maxPreviewRows ?? 10;
  const includeHidden = options.includeHidden ?? false;
  const maxDomNodesBudget = options.maxDomNodesBudget ?? 50000;

  const analyzedTables = findTables(doc, {
    includeHidden,
    maxPreviewRows,
    detectedPagination: paginationSignals.strategy
  });

  const repeatingGroups = detectRepeatingGroups(doc);
  const groupTables: AnalyzedTable[] = repeatingGroups.map((g) =>
    convertGroupToDetectedTable(g, doc, paginationSignals)
  );

  // Layer 1 platform workflow recognition & extraction for the 20 supported sites
  const wfMatches = url ? matchBuiltInWorkflows(url, doc) : [];
  const topWfMatch = wfMatches.find((m) => m.match.matched);
  let workflowTable: AnalyzedTable | null = null;
  let workflowNameUsed: string | null = null;
  if (topWfMatch) {
    const wf = topWfMatch.workflow;
    const wfExtraction = extractWithWorkflow(wf, doc, { maxRecords: maxPreviewRows });
    if (wfExtraction.records.length > 0) {
      workflowNameUsed = wf.name;
      const baseFields = toFieldSchemas(wf.layeredFields).map((f) => {
        const resolvedSel = wfExtraction.matchedFieldSelectors?.[f.key] ?? f.selector;
        const samples = wfExtraction.records
          .slice(0, 5)
          .map((r) => r.values[f.key])
          .filter((v): v is string | number | boolean => v !== null && v !== undefined && String(v).trim() !== '')
          .map(String);
        return {
          ...f,
          selector: resolvedSel,
          sampleValues: samples
        };
      });

      const resolvedRowSel = wfExtraction.matchedRowSelector || wf.config.rowSelector;
      const matchedFirstRow = safeQuerySelector(doc, resolvedRowSel);
      const containerEl = matchedFirstRow?.parentElement ?? safeQuerySelector(doc, wf.config.containerSelector);

      workflowTable = {
        id: `workflow_${wf.id}`,
        label: wf.name,
        sourceKind: baseFields.some((f) => f.key === 'image' || f.key === 'price' || f.key === 'rating')
          ? 'card-list'
          : 'repeating-list',
        region: containerEl ? getContainerRegion(containerEl) : 'main',
        selector: containerEl ? generateUniqueSelector(containerEl) : wf.config.containerSelector,
        rowSelector: resolvedRowSel,
        hasHeaders: false,
        hasColspanOrRowspan: false,
        isScrollable: false,
        rowCount: Math.max(wfExtraction.rawRowCount, wfExtraction.records.length),
        columnCount: baseFields.length,
        confidence: 98,
        confidenceLevel: 'High',
        boundingBox: containerEl ? computeBoundingBox(containerEl) : undefined,
        fields: baseFields,
        previewRows: wfExtraction.records.map((r) => {
          const obj: Record<string, string> = {};
          for (const f of baseFields) {
            const v = r.values[f.key];
            obj[f.key] = v === null || v === undefined ? '' : String(v);
          }
          return obj;
        }),
        paginationHint: paginationSignals.strategy ?? wf.config.pagination,
        emptyCellCount: 0,
        duplicateRowCount: wfExtraction.deduplicatedCount,
        hiddenColumnCount: 0,
        hiddenColumns: [],
        nestedLinkCount: baseFields.some((f) => f.dataType === 'url') ? wfExtraction.records.length : 0,
        embeddedImageCount: baseFields.some((f) => f.dataType === 'image') ? wfExtraction.records.length : 0,
        hasExpandableRows: false,
        paginationStatus: paginationSignals.summary
      };
    }
  }

  const genericSorted = [...analyzedTables, ...groupTables].sort(
    (a, b) => b.confidence - a.confidence
  );
  const allDetectedTables: AnalyzedTable[] = workflowTable
    ? [workflowTable, ...genericSorted]
    : genericSorted;

  const recommendedTableId = allDetectedTables[0]?.id ?? null;

  const classified = classifyCategoryAndLayout({
    url,
    title,
    doc,
    tables: analyzedTables,
    repeatingGroups,
    structuredData,
    entities
  });
  let category = classified.category;
  let layoutType = classified.layoutType;
  if (topWfMatch && category === 'general') {
    const wfCat = topWfMatch.workflow.category;
    if (wfCat === 'ecommerce') category = 'e-commerce';
    else if (wfCat === 'directory' || wfCat === 'leads') category = 'directory';
    else if (wfCat === 'realestate') category = 'real-estate';
    else if (wfCat === 'jobs') category = 'job-portal';
    else if (wfCat === 'content' || wfCat === 'media') category = 'news';
  }
  if (workflowTable && layoutType === 'unknown') {
    layoutType = category === 'e-commerce' ? 'product-listing' : 'directory';
  }

  const fieldCandidates = collectFieldCandidates(
    analyzedTables,
    repeatingGroups,
    entities
  );

  const hasLoadingSkeleton =
    safeQuerySelector(doc, '.skeleton, [aria-busy="true"], [data-loading="true"]') !== null;
  const hasDynamicContent =
    hasLoadingSkeleton ||
    paginationSignals.mode === 'load-more' ||
    paginationSignals.mode === 'infinite-scroll' ||
    paginationSignals.mode === 'inner-scroll' ||
    expandableSections.length > 0;

  const isPartialInspection =
    accessGates.hasCaptcha ||
    accessGates.hasLoginWall ||
    accessGates.hasPaywall ||
    hasLoadingSkeleton ||
    totalDomNodes > maxDomNodesBudget;

  if (hasLoadingSkeleton) {
    warnings.push('Async loading skeleton detected; additional records may hydrate shortly.');
  }
  if (totalDomNodes > maxDomNodesBudget) {
    warnings.push(
      `Large DOM (${totalDomNodes} nodes) exceeded fast budget; partial heuristics applied.`
    );
  }

  const explanationBullets: string[] = [];
  explanationBullets.push(
    `Website recognized (${domain}, category: ${category}).`
  );

  const detectedParts: string[] = [`layout "${layoutType}"`];
  if (analyzedTables.length > 0) {
    detectedParts.push(`${analyzedTables.length} structured table${analyzedTables.length === 1 ? '' : 's'}`);
  }
  if (structuredData.length > 0) {
    const formats = Array.from(new Set(structuredData.map((s) => s.format))).join(', ');
    detectedParts.push(`${structuredData.length} structured metadata block${structuredData.length === 1 ? '' : 's'} (${formats})`);
  }
  explanationBullets.push(`Detected: ${detectedParts.join(', ')}.`);

  if (repeatingGroups.length > 0) {
    const primaryGroup = repeatingGroups[0]!;
    const itemNoun =
      category === 'e-commerce'
        ? 'product cards'
        : category === 'directory'
          ? 'business listings'
          : category === 'job-portal'
            ? 'job cards'
            : 'repeating items';
    explanationBullets.push(`Found: ${primaryGroup.itemCount} ${itemNoun}.`);
  } else if (analyzedTables.length > 0) {
    const topTable = analyzedTables[0]!;
    explanationBullets.push(
      `Found: ${topTable.rowCount} rows × ${topTable.columnCount} columns in primary table.`
    );
  }

  if (workflowNameUsed && workflowTable) {
    explanationBullets.push(
      `Recommended workflow: ${workflowNameUsed} (${workflowTable.rowCount} items matched).`
    );
  }
  explanationBullets.push(`Pagination detected: ${paginationSignals.summary}.`);

  const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const inspectionTimeMs = Math.max(0, Math.round(endTime - startTime));

  const tablesAsBase: DetectedTable[] = allDetectedTables;

  return {
    url,
    title,
    domain,
    inspectedAt: Date.now(),
    tables: tablesAsBase,
    recommendedTableId,
    structuredData,
    detectedPagination: paginationSignals.strategy,
    hasDynamicContent,
    frameCount: typeof window !== 'undefined' && doc.defaultView ? doc.defaultView.frames.length : 0,
    diagnostics: {
      totalDomNodes,
      inspectionTimeMs,
      warnings
    },
    category,
    layoutType,
    repeatingGroups,
    fieldCandidates,
    expandableSections,
    paginationSignals,
    unstructuredEntities: entities,
    structuredDataValidation,
    accessGates,
    isPartialInspection,
    explanationBullets,
    analyzedTables: allDetectedTables
  };
}
