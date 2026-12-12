import type { StructuredDataBlock } from '@/types';
import {
  isElementVisible,
  normalizeWhitespace,
  resolveAbsoluteUrl,
  safeQuerySelectorAll
} from '@/utils/dom-utils';

export interface StructuredDataValidation {
  blockIndex: number;
  format: StructuredDataBlock['format'];
  schemaType?: string;
  matchedFields: number;
  totalCheckedFields: number;
  isConsistentWithDom: boolean;
  notes: string[];
}

export interface UnstructuredEntitiesResult {
  headings: string[];
  prices: string[];
  phones: string[];
  emails: string[];
  dates: string[];
  ratings: string[];
  links: Array<{ text: string; href: string }>;
  images: Array<{ alt: string; src: string }>;
}

export interface AccessGateDetection {
  hasCaptcha: boolean;
  hasLoginWall: boolean;
  hasPaywall: boolean;
  hasPasswordField: boolean;
  warnings: string[];
}

const SKIPPED_TEXT_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TEMPLATE',
  'SVG',
  'HEAD'
]);

const PRICE_REGEX =
  /(?:[$€£¥₹]|USD|EUR|GBP|CAD|AUD)\s?\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?\s?(?:USD|EUR|GBP)/g;
const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_REGEX =
  /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]?\d{3,4}[\s.-]?\d{3,4}/g;
const DATE_REGEX =
  /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}|\d{1,2}-(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*-\d{4})\b/gi;
const RATING_REGEX =
  /\b(?:\d(?:\.\d)?\s*(?:\/\s*5|out of 5|stars?)|★\s*\d(?:\.\d)?)\b/gi;
const NON_PHONE_HINT_REGEX =
  /(?:[$€£¥₹]|USD|EUR|GBP|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b)/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getSchemaTypeFromJsonLd(obj: Record<string, unknown>): string | undefined {
  const rawType = obj['@type'];
  if (typeof rawType === 'string' && rawType.trim().length > 0) {
    return rawType.trim();
  }
  if (Array.isArray(rawType)) {
    const first = rawType.find((v): v is string => typeof v === 'string' && v.trim().length > 0);
    return first?.trim();
  }
  return undefined;
}

/**
 * Safely parses JSON-LD script blocks using JSON.parse only.
 * Never evaluates or executes script tags.
 */
export function extractJsonLdBlocks(
  doc: Document,
  warnings: string[] = []
): StructuredDataBlock[] {
  const blocks: StructuredDataBlock[] = [];
  const scripts = safeQuerySelectorAll<HTMLScriptElement>(
    doc,
    'script[type="application/ld+json"]'
  );

  for (const script of scripts) {
    const rawText = script.textContent?.trim();
    if (!rawText) {
      continue;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      warnings.push('Skipped malformed JSON-LD script block.');
      continue;
    }

    if (Array.isArray(parsed)) {
      const records = parsed.filter(isRecord);
      if (records.length > 0) {
        const schemaType = getSchemaTypeFromJsonLd(records[0]!);
        blocks.push({
          format: 'json-ld',
          schemaType,
          itemCount: records.length,
          rawData: records
        });
      }
      continue;
    }

    if (isRecord(parsed)) {
      const graph = parsed['@graph'];
      if (Array.isArray(graph)) {
        const graphItems = graph.filter(isRecord);
        const primaryType =
          getSchemaTypeFromJsonLd(parsed) ??
          (graphItems[0] ? getSchemaTypeFromJsonLd(graphItems[0]) : undefined);
        blocks.push({
          format: 'json-ld',
          schemaType: primaryType,
          itemCount: graphItems.length || 1,
          rawData: graphItems.length > 0 ? graphItems : parsed
        });
        continue;
      }

      const itemList = parsed['itemListElement'];
      const itemCount = Array.isArray(itemList) ? itemList.length : 1;
      blocks.push({
        format: 'json-ld',
        schemaType: getSchemaTypeFromJsonLd(parsed),
        itemCount: itemCount > 0 ? itemCount : 1,
        rawData: parsed
      });
    }
  }

  return blocks;
}

function readMicrodataPropertyValue(el: Element, baseUrl?: string): unknown {
  if (el.hasAttribute('itemscope')) {
    return extractMicrodataNode(el, baseUrl);
  }

  const tag = el.tagName.toLowerCase();
  if (tag === 'meta') {
    return normalizeWhitespace(el.getAttribute('content') ?? '');
  }
  if (tag === 'a' || tag === 'area' || tag === 'link') {
    const href = el.getAttribute('href') ?? '';
    return href ? resolveAbsoluteUrl(href, baseUrl) : normalizeWhitespace(el.textContent ?? '');
  }
  if (tag === 'img' || tag === 'audio' || tag === 'video' || tag === 'source') {
    const src =
      el.getAttribute('data-src') ??
      el.getAttribute('data-lazy-src') ??
      el.getAttribute('src') ??
      '';
    return src ? resolveAbsoluteUrl(src, baseUrl) : '';
  }
  if (tag === 'time') {
    return normalizeWhitespace(el.getAttribute('datetime') ?? el.textContent ?? '');
  }
  if (tag === 'data') {
    return normalizeWhitespace(el.getAttribute('value') ?? el.textContent ?? '');
  }

  const contentAttr = el.getAttribute('content');
  if (contentAttr !== null && contentAttr.trim().length > 0) {
    return normalizeWhitespace(contentAttr);
  }

  return normalizeWhitespace(el.textContent ?? '');
}

function extractMicrodataNode(
  scopeEl: Element,
  baseUrl?: string
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const itemType = scopeEl.getAttribute('itemtype');
  if (itemType) {
    const shortType = itemType.trim().split('/').pop() ?? itemType.trim();
    result['@type'] = shortType;
    result['itemType'] = itemType.trim();
  }

  const propEls = safeQuerySelectorAll(scopeEl, '[itemprop]');
  for (const propEl of propEls) {
    // Only capture properties belonging directly to this itemscope (not nested child itemscopes).
    const closestScope = propEl.parentElement?.closest('[itemscope]');
    if (closestScope && closestScope !== scopeEl && scopeEl.contains(closestScope)) {
      continue;
    }

    const propNames = (propEl.getAttribute('itemprop') ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (propNames.length === 0) {
      continue;
    }

    const val = readMicrodataPropertyValue(propEl, baseUrl);
    for (const propName of propNames) {
      const existing = result[propName];
      if (existing === undefined) {
        result[propName] = val;
      } else if (Array.isArray(existing)) {
        existing.push(val);
      } else {
        result[propName] = [existing, val];
      }
    }
  }

  return result;
}

/**
 * Extracts top-level Schema.org Microdata ([itemscope]/[itemprop]) grouped by schema type.
 */
export function extractMicrodataBlocks(doc: Document): StructuredDataBlock[] {
  const allScopes = safeQuerySelectorAll(doc, '[itemscope]');
  const topLevelScopes = allScopes.filter((el) => {
    const parentScope = el.parentElement?.closest('[itemscope]');
    return !parentScope;
  });

  if (topLevelScopes.length === 0) {
    return [];
  }

  const baseUrl = doc.baseURI || undefined;
  const grouped = new Map<string, Record<string, unknown>[]>();

  for (const scope of topLevelScopes) {
    const record = extractMicrodataNode(scope, baseUrl);
    const typeKey =
      typeof record['@type'] === 'string' && record['@type'].length > 0
        ? record['@type']
        : 'MicrodataItem';
    const list = grouped.get(typeKey) ?? [];
    list.push(record);
    grouped.set(typeKey, list);
  }

  const blocks: StructuredDataBlock[] = [];
  for (const [schemaType, items] of grouped.entries()) {
    blocks.push({
      format: 'microdata',
      schemaType,
      itemCount: items.length,
      rawData: items.length === 1 ? items[0]! : items
    });
  }
  return blocks;
}

/**
 * Extracts Open Graph (<meta property="og:...">) and standard page metadata.
 */
export function extractOpenGraphAndMetaBlocks(doc: Document): StructuredDataBlock[] {
  const blocks: StructuredDataBlock[] = [];
  const ogData: Record<string, string> = {};
  const metaData: Record<string, string> = {};

  const metas = safeQuerySelectorAll<HTMLMetaElement>(doc, 'meta');
  for (const meta of metas) {
    const prop = meta.getAttribute('property')?.trim();
    const name = meta.getAttribute('name')?.trim();
    const content = normalizeWhitespace(meta.getAttribute('content') ?? '');
    if (!content) {
      continue;
    }

    if (prop && prop.toLowerCase().startsWith('og:')) {
      ogData[prop] = content;
    } else if (name && /^(description|keywords|author|twitter:|robots)/i.test(name)) {
      metaData[name] = content;
    }
  }

  if (Object.keys(ogData).length > 0) {
    blocks.push({
      format: 'open-graph',
      schemaType: ogData['og:type'] ?? 'OpenGraph',
      itemCount: 1,
      rawData: ogData
    });
  }

  if (Object.keys(metaData).length > 0) {
    blocks.push({
      format: 'meta',
      schemaType: 'PageMeta',
      itemCount: 1,
      rawData: metaData
    });
  }

  return blocks;
}

/**
 * Extracts RDFa annotations ([vocab], [typeof], [property]) into StructuredDataBlock entries.
 */
export function extractRdfaBlocks(doc: Document): StructuredDataBlock[] {
  const rdfaScopes = safeQuerySelectorAll(doc, '[typeof], [vocab]');
  if (rdfaScopes.length === 0) {
    return [];
  }

  const baseUrl = doc.baseURI || undefined;
  const items: Record<string, unknown>[] = [];

  for (const scope of rdfaScopes) {
    const propEls = safeQuerySelectorAll(scope, '[property]');
    if (propEls.length === 0 && !scope.hasAttribute('property')) {
      continue;
    }

    const record: Record<string, unknown> = {};
    const typeofAttr = scope.getAttribute('typeof');
    const vocabAttr = scope.getAttribute('vocab');
    if (typeofAttr) {
      record['@type'] = normalizeWhitespace(typeofAttr);
    }
    if (vocabAttr) {
      record['@vocab'] = normalizeWhitespace(vocabAttr);
    }

    const targets = scope.hasAttribute('property') ? [scope, ...propEls] : propEls;
    for (const el of targets) {
      // Skip Open Graph meta tags already captured by extractOpenGraphAndMetaBlocks
      if (el.tagName.toLowerCase() === 'meta') {
        const p = el.getAttribute('property') ?? '';
        if (p.toLowerCase().startsWith('og:')) {
          continue;
        }
      }
      const closestRdfa = el.parentElement?.closest('[typeof]');
      if (closestRdfa && closestRdfa !== scope && scope.contains(closestRdfa)) {
        continue;
      }

      const propName = normalizeWhitespace(el.getAttribute('property') ?? '');
      if (!propName) {
        continue;
      }

      const value =
        el.getAttribute('content') ??
        el.getAttribute('href') ??
        el.getAttribute('src') ??
        el.textContent ??
        '';
      const normalized =
        el.hasAttribute('href') || el.hasAttribute('src')
          ? resolveAbsoluteUrl(value, baseUrl)
          : normalizeWhitespace(value);
      if (normalized) {
        record[propName] = normalized;
      }
    }

    if (Object.keys(record).length > 0) {
      items.push(record);
    }
  }

  if (items.length === 0) {
    return [];
  }

  return [
    {
      format: 'meta',
      schemaType:
        typeof items[0]?.['@type'] === 'string'
          ? `RDFa:${items[0]['@type']}`
          : 'RDFa',
      itemCount: items.length,
      rawData: items.length === 1 ? items[0]! : items
    }
  ];
}

/**
 * Extracts all embedded structured data blocks (JSON-LD, Microdata, Open Graph, Meta, RDFa).
 */
export function extractStructuredData(
  doc: Document,
  warnings: string[] = []
): StructuredDataBlock[] {
  return [
    ...extractJsonLdBlocks(doc, warnings),
    ...extractMicrodataBlocks(doc),
    ...extractOpenGraphAndMetaBlocks(doc),
    ...extractRdfaBlocks(doc)
  ];
}

function collectSampleStringsFromObject(
  input: unknown,
  out: string[],
  maxStrings = 12
): void {
  if (out.length >= maxStrings || input === null || input === undefined) {
    return;
  }
  if (typeof input === 'string') {
    const clean = normalizeWhitespace(input);
    if (clean.length >= 3 && !clean.startsWith('http') && !clean.startsWith('data:')) {
      out.push(clean);
    }
    return;
  }
  if (Array.isArray(input)) {
    for (const item of input) {
      collectSampleStringsFromObject(item, out, maxStrings);
      if (out.length >= maxStrings) break;
    }
    return;
  }
  if (isRecord(input)) {
    const priorityKeys = ['name', 'title', 'headline', 'price', 'telephone', 'address'];
    for (const key of priorityKeys) {
      if (key in input) {
        collectSampleStringsFromObject(input[key], out, maxStrings);
      }
    }
    for (const [key, val] of Object.entries(input)) {
      if (key.startsWith('@') || priorityKeys.includes(key)) {
        continue;
      }
      collectSampleStringsFromObject(val, out, maxStrings);
      if (out.length >= maxStrings) break;
    }
  }
}

/**
 * Cross-checks structured data strings against visible DOM text to assess consistency.
 */
export function validateStructuredDataAgainstDom(
  blocks: StructuredDataBlock[],
  doc: Document
): StructuredDataValidation[] {
  const visibleBodyText = normalizeWhitespace(doc.body?.textContent ?? '').toLowerCase();
  const titleText = normalizeWhitespace(doc.title ?? '').toLowerCase();
  const combinedPageText = `${titleText} ${visibleBodyText}`;

  return blocks.map((block, index) => {
    const samples: string[] = [];
    collectSampleStringsFromObject(block.rawData, samples, 10);

    let matchedFields = 0;
    const notes: string[] = [];

    for (const sample of samples) {
      const needle = sample.toLowerCase();
      if (combinedPageText.includes(needle)) {
        matchedFields += 1;
      }
    }

    if (samples.length === 0) {
      notes.push('No comparable text fields found in structured data block.');
    } else if (matchedFields === 0) {
      notes.push('Structured data values were not found in visible page text.');
    } else if (matchedFields < samples.length) {
      notes.push(
        `Matched ${matchedFields} of ${samples.length} structured values against visible DOM.`
      );
    } else {
      notes.push('All sampled structured values match visible page content.');
    }

    return {
      blockIndex: index,
      format: block.format,
      schemaType: block.schemaType,
      matchedFields,
      totalCheckedFields: samples.length,
      isConsistentWithDom: samples.length === 0 || matchedFields > 0,
      notes
    };
  });
}

function collectVisibleTextSegments(root: Element): string[] {
  const segments: string[] = [];
  const doc = root.ownerDocument;
  if (!doc) return segments;

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (SKIPPED_TEXT_TAGS.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
      if (parent.closest('input[type="password"]')) return NodeFilter.FILTER_REJECT;
      if (!isElementVisible(parent)) return NodeFilter.FILTER_REJECT;
      const text = normalizeWhitespace(node.textContent ?? '');
      return text.length > 0 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    }
  });

  let current = walker.nextNode();
  while (current) {
    const text = normalizeWhitespace(current.textContent ?? '');
    if (text) {
      segments.push(text);
    }
    current = walker.nextNode();
  }

  return segments;
}

function pushUnique(target: string[], value: string, limit = 100): void {
  if (target.length >= limit) return;
  const clean = normalizeWhitespace(value);
  if (clean && !target.includes(clean)) {
    target.push(clean);
  }
}

/**
 * Extracts unstructured entities (headings, prices, phones, emails, dates, ratings, links, images)
 * from visible DOM nodes while skipping password inputs and hidden scripts.
 */
export function extractUnstructuredEntities(
  doc: Document,
  maxItemsPerCategory = 100
): UnstructuredEntitiesResult {
  const headings: string[] = [];
  const prices: string[] = [];
  const phones: string[] = [];
  const emails: string[] = [];
  const dates: string[] = [];
  const ratings: string[] = [];
  const links: Array<{ text: string; href: string }> = [];
  const images: Array<{ alt: string; src: string }> = [];

  const body = doc.body;
  if (!body) {
    return { headings, prices, phones, emails, dates, ratings, links, images };
  }

  for (const h of safeQuerySelectorAll(body, 'h1, h2, h3')) {
    if (!isElementVisible(h)) continue;
    pushUnique(headings, h.textContent ?? '', maxItemsPerCategory);
  }

  for (const rEl of safeQuerySelectorAll(body, '[class*="rating"], [itemprop="aggregateRating"]')) {
    if (!isElementVisible(rEl)) continue;
    const rText = normalizeWhitespace(rEl.textContent ?? '');
    for (const match of rText.matchAll(RATING_REGEX)) {
      pushUnique(ratings, match[0], maxItemsPerCategory);
    }
  }

  const baseUrl = doc.baseURI || undefined;
  const seenLinks = new Set<string>();
  for (const anchor of safeQuerySelectorAll<HTMLAnchorElement>(body, 'a[href]')) {
    if (!isElementVisible(anchor)) continue;
    const rawHref = anchor.getAttribute('href') ?? '';
    if (!rawHref || rawHref.startsWith('javascript:')) continue;
    const href = resolveAbsoluteUrl(rawHref, baseUrl);
    if (rawHref.startsWith('mailto:')) {
      const addr = rawHref.replace(/^mailto:/i, '').split('?')[0] ?? '';
      pushUnique(emails, addr, maxItemsPerCategory);
    }
    if (rawHref.startsWith('tel:')) {
      const tel = rawHref.replace(/^tel:/i, '');
      pushUnique(phones, tel, maxItemsPerCategory);
    }
    const text = normalizeWhitespace(anchor.textContent ?? anchor.getAttribute('aria-label') ?? '');
    const sig = `${href}::${text}`;
    if (!seenLinks.has(sig) && links.length < maxItemsPerCategory) {
      seenLinks.add(sig);
      links.push({ text, href });
    }
  }

  const seenImages = new Set<string>();
  for (const img of safeQuerySelectorAll<HTMLImageElement>(body, 'img')) {
    if (!isElementVisible(img)) continue;
    const rawSrc =
      img.getAttribute('data-src') ||
      img.getAttribute('data-lazy-src') ||
      img.getAttribute('data-original') ||
      img.getAttribute('src') ||
      '';
    if (!rawSrc) continue;
    const src = resolveAbsoluteUrl(rawSrc, baseUrl);
    const alt = normalizeWhitespace(img.getAttribute('alt') ?? '');
    if (!seenImages.has(src) && images.length < maxItemsPerCategory) {
      seenImages.add(src);
      images.push({ alt, src });
    }
  }

  const segments = collectVisibleTextSegments(body);
  for (const seg of segments) {
    for (const match of seg.matchAll(PRICE_REGEX)) {
      pushUnique(prices, match[0], maxItemsPerCategory);
    }
    for (const match of seg.matchAll(EMAIL_REGEX)) {
      pushUnique(emails, match[0], maxItemsPerCategory);
    }
    for (const match of seg.matchAll(DATE_REGEX)) {
      pushUnique(dates, match[0], maxItemsPerCategory);
    }
    for (const match of seg.matchAll(RATING_REGEX)) {
      pushUnique(ratings, match[0], maxItemsPerCategory);
    }
    if (!NON_PHONE_HINT_REGEX.test(seg)) {
      for (const match of seg.matchAll(PHONE_REGEX)) {
        const digits = match[0].replace(/\D/g, '');
        if (digits.length >= 7 && digits.length <= 15) {
          pushUnique(phones, match[0], maxItemsPerCategory);
        }
      }
    }
  }

  return { headings, prices, phones, emails, dates, ratings, links, images };
}

/**
 * Detects CAPTCHA challenges, login walls, paywalls, and password fields so
 * Nexora can report access boundaries honestly without attempting any bypass.
 */
export function detectAccessGates(doc: Document): AccessGateDetection {
  const warnings: string[] = [];

  const hasPasswordField =
    safeQuerySelectorAll(doc, 'input[type="password"]').length > 0;
  if (hasPasswordField) {
    warnings.push(
      'Password input detected; sensitive credential fields are strictly excluded from inspection and extraction.'
    );
  }

  const hasCaptcha =
    safeQuerySelectorAll(
      doc,
      '.g-recaptcha, .h-captcha, .cf-turnstile, iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"]'
    ).length > 0 ||
    /\b(verify you are human|complete the captcha)\b/i.test(
      doc.body?.textContent ?? ''
    );
  if (hasCaptcha) {
    warnings.push(
      'CAPTCHA or anti-bot verification detected; extraction stops at verification boundaries.'
    );
  }

  const hasPaywall =
    safeQuerySelectorAll(
      doc,
      '[class*="paywall"], [id*="paywall"], [data-paywall]'
    ).length > 0;
  if (hasPaywall) {
    warnings.push('Paywall container detected; only publicly visible DOM content is inspected.');
  }

  const hasLoginWall =
    hasPasswordField &&
    safeQuerySelectorAll(doc, 'main table, main article, .product-card, .listing-card')
      .length === 0;
  if (hasLoginWall) {
    warnings.push('Login gate detected; authenticated content cannot be inspected automatically.');
  }

  return {
    hasCaptcha,
    hasLoginWall,
    hasPaywall,
    hasPasswordField,
    warnings
  };
}
