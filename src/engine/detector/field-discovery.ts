import type {
  DiscoveredFieldCandidate,
  FieldDataType,
  FieldExtractAttribute,
  FieldSchema
} from '@/types';
import {
  extractElementValue,
  generateRelativeSelector,
  isElementVisible,
  normalizeWhitespace,
  safeQuerySelector,
  safeQuerySelectorAll
} from '@/utils/dom-utils';
import { extractRecordsFromDocument } from '@/engine/extractor';

export interface DiscoverTableFieldsOptions {
  rowSelector: string;
  containerSelector?: string;
  existingFields: FieldSchema[];
  includeHidden?: boolean;
  maxSampleRows?: number;
}

export interface ExtractTablePreviewOptions {
  containerSelector?: string;
  rowSelector: string;
  fields: FieldSchema[];
  includeHidden?: boolean;
  maxRows?: number;
}

interface RawCandidateSpec {
  selector: string;
  attribute: FieldExtractAttribute;
  dataAttribute?: string;
  nameHint: string;
  keyBase: string;
  dataType: FieldDataType;
  sourceHint: string;
  priority: number;
}

const IGNORED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'PATH']);

function slugifyKey(text: string, fallback = 'field'): string {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

function stripNthOfType(selector: string): string {
  return selector.replace(/:nth-of-type\(\d+\)/g, '');
}

function toTitleCase(input: string): string {
  return input
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, 4)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function inferTypeFromValues(values: string[], attribute: FieldExtractAttribute, keyHint: string): FieldDataType {
  if (attribute === 'src') return 'image';
  if (attribute === 'href') return 'url';
  const nonEmpty = values.filter(Boolean);
  if (nonEmpty.length === 0) return 'text';

  if (nonEmpty.every((v) => /^https?:\/\//i.test(v))) return 'url';
  if (
    /price|cost|mrp|salary|fee|discount_price/i.test(keyHint) ||
    nonEmpty.every((v) => /^[$€£¥₹]\s?\d/.test(v))
  ) {
    return 'currency';
  }
  if (
    /rating|star/i.test(keyHint) ||
    nonEmpty.every((v) => /^\d(\.\d{1,2})?\s*(\/\s*5|stars?|out of 5)?$/i.test(v))
  ) {
    return 'rating';
  }
  if (nonEmpty.every((v) => /^-?\d[\d,.]*$/.test(v))) return 'number';
  return 'text';
}

function inferSemanticLabelFromElement(
  el: Element,
  sampleText: string,
  attribute: FieldExtractAttribute,
  dataAttribute?: string
): { name: string; keyBase: string; sourceHint: string; priority: number } {
  if (attribute === 'data' && dataAttribute) {
    const cleanAttr = dataAttribute.replace(/^data-/, '');
    const title = toTitleCase(cleanAttr) || 'Data Attribute';
    return {
      name: title,
      keyBase: slugifyKey(cleanAttr, 'data_attr'),
      sourceHint: `Attribute: ${dataAttribute}`,
      priority: 45
    };
  }

  if (attribute === 'alt') {
    return {
      name: 'Image Alt Text',
      keyBase: 'image_alt',
      sourceHint: 'Image / Alt',
      priority: 55
    };
  }

  if (attribute === 'src') {
    return {
      name: 'Extra Image',
      keyBase: 'extra_image',
      sourceHint: 'Image / Alt',
      priority: 75
    };
  }

  if (attribute === 'href') {
    const lowerText = sampleText.toLowerCase();
    const cls = (typeof el.className === 'string' ? el.className : '').toLowerCase();
    if (/shop|store|seller|vendor|merchant/.test(`${cls} ${lowerText}`)) {
      return {
        name: 'Shop URL',
        keyBase: 'shop_url',
        sourceHint: 'Link URL',
        priority: 82
      };
    }
    return {
      name: sampleText && sampleText.length <= 24 ? `${toTitleCase(sampleText)} URL` : 'Secondary URL',
      keyBase: sampleText && sampleText.length <= 24 ? `${slugifyKey(sampleText)}_url` : 'secondary_url',
      sourceHint: 'Link URL',
      priority: 76
    };
  }

  const cls = (typeof el.className === 'string' ? el.className : '').toLowerCase();
  const itemprop = (el.getAttribute('itemprop') ?? '').toLowerCase();
  const combined = `${cls} ${itemprop} ${sampleText}`.toLowerCase();

  if (/\b(free shipping|shipping|delivery|ships free|free delivery)\b/.test(combined)) {
    return { name: 'Shipping', keyBase: 'shipping', sourceHint: 'Badge / Text', priority: 95 };
  }
  if (/\b(% off|off|discount|save|sale|markdown)\b/.test(combined) || /strike|was|orig|mrp/.test(cls)) {
    const isOrig = /was|orig|mrp|strike/.test(cls) || /^[$€£¥₹]\s?\d/.test(sampleText);
    return {
      name: isOrig ? 'Original Price' : 'Discount / Sale',
      keyBase: isOrig ? 'original_price' : 'discount',
      sourceHint: 'Price / Discount',
      priority: 94
    };
  }
  if (/\b(star seller|bestseller|best seller|top pick|popular|featured|etsys pick|badge|tag)\b/.test(combined)) {
    return { name: 'Badge', keyBase: 'badge', sourceHint: 'Badge / Text', priority: 93 };
  }
  if (/\b(only \d+ left|in stock|low stock|out of stock|almost gone|stock|available)\b/.test(combined)) {
    return { name: 'Availability', keyBase: 'availability', sourceHint: 'Badge / Text', priority: 92 };
  }
  if (/\b(sponsored|ad by|advertisement)\b/.test(combined)) {
    return { name: 'Sponsored / Ad', keyBase: 'sponsored', sourceHint: 'Badge / Text', priority: 88 };
  }
  if (/\b(shop|seller|store|brand|vendor|author|by )\b/.test(combined)) {
    return { name: 'Seller / Brand', keyBase: 'seller', sourceHint: 'Secondary Text', priority: 90 };
  }
  if (/\b(digital download|instant download|customizable|personalizable)\b/.test(combined)) {
    return { name: 'Product Tag', keyBase: 'product_tag', sourceHint: 'Badge / Text', priority: 87 };
  }
  if (attribute === 'title') {
    return { name: 'Tooltip / Title', keyBase: 'tooltip_title', sourceHint: 'Title Tooltip', priority: 60 };
  }

  // Derive concise name from semantic CSS class or Aria label
  const aria = el.getAttribute('aria-label');
  if (aria && aria.trim().length > 0 && aria.trim().length <= 32) {
    const cleaned = toTitleCase(aria);
    if (cleaned) {
      return {
        name: cleaned,
        keyBase: slugifyKey(cleaned, 'detail'),
        sourceHint: 'Aria Label',
        priority: 72
      };
    }
  }

  const classTokens = (typeof el.className === 'string' ? el.className : '')
    .split(/\s+/)
    .filter(
      (c) =>
        c.length >= 3 &&
        c.length <= 28 &&
        !/^(wt-|a-|s-|css-|sc-|flex|grid|text-|bg-|p-|m-|px-|py-|mx-|my-|w-|h-|col-|row-)/.test(c)
    );

  if (classTokens.length > 0) {
    const readable = toTitleCase(classTokens[0]!);
    if (readable && readable.length >= 3) {
      return {
        name: readable,
        keyBase: slugifyKey(classTokens[0]!, 'detail'),
        sourceHint: 'Secondary Text',
        priority: 70
      };
    }
  }

  return {
    name: 'Extra Detail',
    keyBase: 'extra_detail',
    sourceHint: 'Secondary Text',
    priority: 65
  };
}

function getLeafPriorityText(el: Element): string {
  const directChildren = Array.from(el.children).filter(
    (c) => !IGNORED_TAGS.has(c.tagName.toUpperCase())
  );
  // Skip broad wrapper divs that contain multiple child blocks unless text is concise
  if (directChildren.length > 3) return '';
  const text = normalizeWhitespace(el.textContent ?? '');
  if (!text || text.length > 160) return '';
  if (directChildren.length > 0) {
    // Prefer leaf elements when a child carries the exact same text
    const hasSameTextChild = directChildren.some(
      (c) => normalizeWhitespace(c.textContent ?? '') === text
    );
    if (hasSameTextChild) return '';
  }
  return text;
}

function getSignatureForValues(values: string[]): string {
  return values.map((v) => normalizeWhitespace(v).toLowerCase()).join('\u0001');
}

function resolveCandidateRows(
  doc: Document,
  rowSelector: string,
  containerSelector?: string,
  maxRows = 10
): Element[] {
  const container: ParentNode =
    (containerSelector ? safeQuerySelector(doc, containerSelector) : null) ?? doc;
  let rows = safeQuerySelectorAll(container, rowSelector);
  if (rows.length === 0 && container !== doc) {
    rows = safeQuerySelectorAll(doc, rowSelector);
  }
  return rows.slice(0, maxRows);
}

/**
 * Scans the live document rows of an existing detected table/card-list and discovers
 * unmapped nested details (badges, shipping info, discounts, secondary links, aria labels,
 * image alt text, and clean data-* attributes) that users can select & add as columns.
 */
export function discoverAdditionalTableFields(
  doc: Document,
  options: DiscoverTableFieldsOptions
): DiscoveredFieldCandidate[] {
  const maxSampleRows = Math.max(2, Math.min(12, options.maxSampleRows ?? 8));
  const sampleRows = resolveCandidateRows(
    doc,
    options.rowSelector,
    options.containerSelector,
    maxSampleRows
  );
  if (sampleRows.length === 0) return [];

  const includeHidden = options.includeHidden ?? false;

  // Snapshot existing fields so we avoid exact selector collisions AND exact value duplicates
  const existingKeys = new Set<string>(options.existingFields.map((f) => f.key));
  const existingNames = new Set<string>(
    options.existingFields.map((f) => f.name.trim().toLowerCase())
  );
  const existingSpecSigs = new Set<string>();
  const seenValueSigs = new Set<string>();

  for (const field of options.existingFields) {
    existingSpecSigs.add(
      `${field.selector}::${field.attribute}::${field.dataAttribute ?? ''}`
    );
    const existingVals = sampleRows.map((row) => {
      const target =
        !field.selector || field.selector === ':scope'
          ? row
          : safeQuerySelector(row, field.selector);
      return target ? extractElementValue(target, field.attribute, field.dataAttribute) : '';
    });
    const sig = getSignatureForValues(existingVals);
    if (existingVals.some(Boolean)) {
      seenValueSigs.add(sig);
    }
  }

  const candidateSpecs = new Map<string, RawCandidateSpec>();
  const addSpec = (spec: RawCandidateSpec) => {
    const specSig = `${spec.selector}::${spec.attribute}::${spec.dataAttribute ?? ''}`;
    if (existingSpecSigs.has(specSig) || candidateSpecs.has(specSig)) return;
    candidateSpecs.set(specSig, spec);
  };

  // Inspect the first 3 rows so optional badges missing from row 0 are still found
  const inspectRows = sampleRows.slice(0, 3);
  for (const row of inspectRows) {
    // 1. Clean data-* attributes directly on row root
    for (const attr of Array.from(row.attributes)) {
      if (!attr.name.startsWith('data-')) continue;
      if (/^data-(testid|test|react|v-|action|click|index|index-|appears|behat)/.test(attr.name)) {
        continue;
      }
      const val = normalizeWhitespace(attr.value);
      if (!val || val.length > 96 || /^[\[{]/.test(val)) continue;
      const meta = inferSemanticLabelFromElement(row, val, 'data', attr.name);
      addSpec({
        selector: ':scope',
        attribute: 'data',
        dataAttribute: attr.name,
        nameHint: meta.name,
        keyBase: meta.keyBase,
        dataType: 'text',
        sourceHint: meta.sourceHint,
        priority: meta.priority
      });
    }

    // 2. Descendant elements
    const nodes = safeQuerySelectorAll(
      row,
      'span, p, div, strong, em, small, bdi, time, li, label, h1, h2, h3, h4, h5, a[href], img, [aria-label], [title], [itemprop], td, th, dd'
    );

    let inspectedCount = 0;
    for (const el of nodes) {
      if (inspectedCount >= 90) break;
      if (IGNORED_TAGS.has(el.tagName.toUpperCase())) continue;
      const tag = el.tagName.toLowerCase();
      if (!includeHidden && tag !== 'img' && !isElementVisible(el)) continue;

      const relRaw = generateRelativeSelector(el, row);
      const relSel = stripNthOfType(relRaw) || relRaw;
      if (!relSel || relSel === ':scope') continue;
      inspectedCount += 1;

      if (tag === 'a' && el.hasAttribute('href')) {
        const linkText = normalizeWhitespace(el.textContent ?? '');
        const meta = inferSemanticLabelFromElement(el, linkText, 'href');
        addSpec({
          selector: relSel,
          attribute: 'href',
          nameHint: meta.name,
          keyBase: meta.keyBase,
          dataType: 'url',
          sourceHint: meta.sourceHint,
          priority: meta.priority
        });
      }

      if (tag === 'img') {
        const srcVal =
          el.getAttribute('data-src') ||
          el.getAttribute('data-lazy-src') ||
          el.getAttribute('src') ||
          '';
        if (srcVal) {
          const meta = inferSemanticLabelFromElement(el, '', 'src');
          addSpec({
            selector: relSel,
            attribute: 'src',
            nameHint: meta.name,
            keyBase: meta.keyBase,
            dataType: 'image',
            sourceHint: meta.sourceHint,
            priority: meta.priority
          });
        }
        const altVal = normalizeWhitespace(el.getAttribute('alt') ?? '');
        if (altVal && altVal.length > 2) {
          const meta = inferSemanticLabelFromElement(el, altVal, 'alt');
          addSpec({
            selector: relSel,
            attribute: 'alt',
            nameHint: meta.name,
            keyBase: meta.keyBase,
            dataType: 'text',
            sourceHint: meta.sourceHint,
            priority: meta.priority
          });
        }
      }

      const leafText = getLeafPriorityText(el);
      if (leafText) {
        const meta = inferSemanticLabelFromElement(el, leafText, 'text');
        addSpec({
          selector: relSel,
          attribute: 'text',
          nameHint: meta.name,
          keyBase: meta.keyBase,
          dataType: 'text',
          sourceHint: meta.sourceHint,
          priority: meta.priority
        });
      }

      const ariaLabel = normalizeWhitespace(el.getAttribute('aria-label') ?? '');
      if (ariaLabel && ariaLabel !== leafText && ariaLabel.length <= 120) {
        const meta = inferSemanticLabelFromElement(el, ariaLabel, 'aria-label' as FieldExtractAttribute);
        addSpec({
          selector: relSel,
          attribute: 'data',
          dataAttribute: 'aria-label',
          nameHint: meta.name,
          keyBase: meta.keyBase,
          dataType: 'text',
          sourceHint: 'Aria Label',
          priority: 62
        });
      }

      const titleAttr = normalizeWhitespace(el.getAttribute('title') ?? '');
      if (titleAttr && titleAttr !== leafText && titleAttr.length <= 120) {
        const meta = inferSemanticLabelFromElement(el, titleAttr, 'title');
        addSpec({
          selector: relSel,
          attribute: 'title',
          nameHint: meta.name,
          keyBase: meta.keyBase,
          dataType: 'text',
          sourceHint: 'Title Tooltip',
          priority: 58
        });
      }
    }
  }

  // Evaluate all candidate specs across sampleRows
  const evaluated: Array<{
    spec: RawCandidateSpec;
    values: string[];
    matchCount: number;
    sampleValues: string[];
    sig: string;
  }> = [];

  for (const spec of candidateSpecs.values()) {
    const rowValues = sampleRows.map((row) => {
      const target =
        spec.selector === ':scope' ? row : safeQuerySelector(row, spec.selector);
      if (!target) return '';
      if (!includeHidden && spec.selector !== ':scope' && target.tagName.toLowerCase() !== 'img' && !isElementVisible(target)) {
        return '';
      }
      return extractElementValue(target, spec.attribute, spec.dataAttribute);
    });

    const nonEmpty = rowValues.filter(Boolean);
    if (nonEmpty.length === 0) continue;

    // Skip single noisy string that looks identical to a long unparsed card dump
    if (nonEmpty[0]!.length > 160) continue;

    const sig = getSignatureForValues(rowValues);
    if (seenValueSigs.has(sig)) continue;

    const uniqueSamples: string[] = [];
    for (const val of nonEmpty) {
      if (!uniqueSamples.includes(val)) uniqueSamples.push(val);
      if (uniqueSamples.length >= 4) break;
    }

    evaluated.push({
      spec,
      values: rowValues,
      matchCount: nonEmpty.length,
      sampleValues: uniqueSamples,
      sig
    });
  }

  // Sort by semantic priority * coverage so meaningful badges/shipping/discounts come first
  evaluated.sort((a, b) => {
    const scoreA = a.spec.priority + (a.matchCount / sampleRows.length) * 35;
    const scoreB = b.spec.priority + (b.matchCount / sampleRows.length) * 35;
    return scoreB - scoreA;
  });

  const acceptedVectors: string[][] = [];
  const hasHighOverlap = (vec: string[]): boolean => {
    const nonEmptyCount = vec.filter(Boolean).length;
    if (nonEmptyCount === 0) return false;
    return acceptedVectors.some((existing) => {
      let same = 0;
      for (let i = 0; i < vec.length; i += 1) {
        if (vec[i] && vec[i] === existing[i]) same += 1;
      }
      return same / nonEmptyCount >= 0.8;
    });
  };

  const results: DiscoveredFieldCandidate[] = [];
  for (const item of evaluated) {
    if (seenValueSigs.has(item.sig)) continue;
    const normalizedVec = item.values.map((v) => normalizeWhitespace(v).toLowerCase());
    if (hasHighOverlap(normalizedVec)) continue;
    seenValueSigs.add(item.sig);
    acceptedVectors.push(normalizedVec);

    // Ensure unique key and human name across existing fields & newly added candidates
    let key = item.spec.keyBase;
    let name = item.spec.nameHint;
    let suffix = 2;
    while (existingKeys.has(key) || existingNames.has(name.toLowerCase())) {
      key = `${item.spec.keyBase}_${suffix}`;
      name = `${item.spec.nameHint} ${suffix}`;
      suffix += 1;
    }
    existingKeys.add(key);
    existingNames.add(name.toLowerCase());

    const dataType = inferTypeFromValues(item.sampleValues, item.spec.attribute, key);

    const field: FieldSchema = {
      id: `disc_${key}_${Date.now().toString(36).slice(-4)}_${results.length}`,
      name,
      key,
      selector: item.spec.selector,
      attribute: item.spec.attribute,
      ...(item.spec.dataAttribute ? { dataAttribute: item.spec.dataAttribute } : {}),
      dataType,
      sampleValues: item.sampleValues,
      confidence: Math.min(0.96, 0.55 + (item.matchCount / sampleRows.length) * 0.4),
      nullable: true,
      enabled: true
    };

    results.push({
      id: field.id,
      field,
      sourceHint: item.spec.sourceHint,
      matchCount: item.matchCount,
      sampleRowCount: sampleRows.length
    });

    if (results.length >= 30) break;
  }

  return results;
}

/**
 * Re-extracts sample preview rows from the active page after user adds or modifies fields on a table.
 */
export function extractTablePreviewRows(
  doc: Document,
  options: ExtractTablePreviewOptions
): Record<string, string>[] {
  const maxRows = Math.max(1, Math.min(500, options.maxRows ?? 10));
  const { records } = extractRecordsFromDocument(
    doc,
    {
      id: 'preview_refresh',
      name: 'Table Preview Refresh',
      containerSelector: options.containerSelector ?? '',
      rowSelector: options.rowSelector,
      fields: options.fields,
      pagination: {
        mode: 'none',
        maxPages: 1,
        delayMs: 0,
        stopOnDuplicateBatch: true
      },
      includeHiddenColumns: options.includeHidden ?? true,
      deduplicateRows: false,
      maxRecords: maxRows,
      waitAfterActionMs: 0,
      timeoutMs: 5000,
      cleaningRules: []
    },
    { pageIndex: 0, startRowIndex: 0 }
  );

  return records.map((rec) => {
    const out: Record<string, string> = {};
    for (const f of options.fields) {
      out[f.key] = String(rec.values[f.key] ?? '');
    }
    return out;
  });
}
