import type { PaginationMode, PaginationStrategy } from '@/types';
import {
  isElementVisible,
  isScrollableElement,
  normalizeWhitespace,
  safeQuerySelector,
  safeQuerySelectorAll
} from '@/utils/dom-utils';

export type AccessGateKind = 'captcha' | 'login-wall' | 'rate-limit';

export interface AccessGateDetection {
  blocked: boolean;
  kind: AccessGateKind | null;
  reason?: string;
  selector?: string;
}

export interface PaginationCandidate {
  mode: PaginationMode;
  selector: string;
  label: string;
  href?: string;
  pageNumber?: number;
  confidence: number;
  disabled: boolean;
}

export interface DetectedPagination {
  strategy: PaginationStrategy;
  candidates: PaginationCandidate[];
  currentPageNumber: number;
  totalPagesDetected?: number;
  nextElementSelector?: string;
  scrollContainerSelector?: string;
  isEndReached: boolean;
  accessGate: AccessGateDetection;
}

export interface PaginationDetectOptions {
  nextSelector?: string;
  loadMoreSelector?: string;
  scrollContainerSelector?: string;
  maxPages?: number;
  delayMs?: number;
}

const NEXT_TEXT_PATTERNS: RegExp[] = [
  /^next(\s+page)?$/i,
  /^next\s*[›»→>]$/i,
  /^[›»→]$/,
  /^older(\s+posts|\s+results)?$/i,
  /^more\s+results$/i,
  /^next\s+results$/i,
  /^forward$/i
];

const LOAD_MORE_TEXT_PATTERNS: RegExp[] = [
  /^load\s+more(\s+\w+){0,3}$/i,
  /^show\s+more(\s+\w+){0,3}$/i,
  /^view\s+more(\s+\w+){0,3}$/i,
  /^see\s+more(\s+\w+){0,3}$/i,
  /^more\s+listings$/i,
  /^more\s+reviews$/i
];

const NEXT_ARIA_PATTERNS: RegExp[] = [
  /\bnext(\s+page|\s+results)?\b/i,
  /\bolder\b/i,
  /\bgo\s+to\s+next\b/i
];

const END_OF_FEED_PATTERNS: RegExp[] = [
  /\bno\s+more\s+(results|items|listings|jobs|products|posts)\b/i,
  /\byou['’]?ve\s+reached\s+the\s+end\b/i,
  /\bend\s+of\s+(results|list|feed)\b/i,
  /\ball\s+\d+\s+(results|items)\s+loaded\b/i
];

const CAPTCHA_SELECTORS: string[] = [
  '.g-recaptcha',
  'iframe[src*="recaptcha"]',
  '.h-captcha',
  'iframe[src*="hcaptcha"]',
  '.cf-turnstile',
  'iframe[src*="challenges.cloudflare.com"]',
  '#captcha-form',
  '[data-sitekey][data-callback]'
];

const CAPTCHA_TEXT_PATTERNS: RegExp[] = [
  /verify\s+you\s+are\s+(a\s+)?human/i,
  /complete\s+the\s+captcha/i,
  /enter\s+the\s+characters\s+you\s+see/i,
  /unusual\s+traffic\s+from\s+your\s+computer/i,
  /are\s+you\s+a\s+robot/i,
  /security\s+check\s+to\s+continue/i
];

const LOGIN_WALL_TEXT_PATTERNS: RegExp[] = [
  /sign\s+in\s+to\s+(continue|view|see\s+more)/i,
  /log\s+in\s+to\s+(continue|view|see\s+more)/i,
  /join\s+now\s+to\s+view/i,
  /authentication\s+required/i
];

const RATE_LIMIT_TEXT_PATTERNS: RegExp[] = [
  /too\s+many\s+requests/i,
  /rate\s+limit\s+exceeded/i,
  /temporarily\s+blocked/i
];

/**
 * Checks whether an interactive element is disabled via HTML or ARIA attributes.
 */
export function isControlDisabled(el: Element): boolean {
  if (el.hasAttribute('disabled')) {
    return true;
  }
  if (el.getAttribute('aria-disabled') === 'true') {
    return true;
  }
  const className = (el.getAttribute('class') ?? '').toLowerCase();
  if (/\b(disabled|is-disabled|a-disabled)\b/.test(className)) {
    return true;
  }
  return false;
}

/**
 * Builds a concise selector targeting `el` so downstream clickers can re-locate it.
 */
function resolveControlSelector(el: Element): string {
  const id = el.getAttribute('id');
  if (id && /^[a-zA-Z_-][\w-]*$/.test(id)) {
    return `#${id}`;
  }
  const testId = el.getAttribute('data-testid') ?? el.getAttribute('data-test');
  if (testId) {
    const attr = el.hasAttribute('data-testid') ? 'data-testid' : 'data-test';
    return `${el.tagName.toLowerCase()}[${attr}="${testId.replace(/"/g, '\\"')}"]`;
  }
  const rel = el.getAttribute('rel');
  if (rel === 'next') {
    return `${el.tagName.toLowerCase()}[rel="next"]`;
  }
  const aria = el.getAttribute('aria-label');
  if (aria) {
    return `${el.tagName.toLowerCase()}[aria-label="${aria.replace(/"/g, '\\"')}"]`;
  }
  const classes = Array.from(el.classList)
    .filter((c) => /^[a-zA-Z_-][\w-]{0,36}$/.test(c) && !/^(active|disabled)$/.test(c))
    .slice(0, 2);
  if (classes.length > 0) {
    return `${el.tagName.toLowerCase()}.${classes.join('.')}`;
  }
  return el.tagName.toLowerCase();
}

/**
 * Detects CAPTCHA challenges, login walls, or rate-limit blocks without attempting any bypass.
 */
export function detectAccessGate(doc: Document): AccessGateDetection {
  for (const selector of CAPTCHA_SELECTORS) {
    const match = safeQuerySelector(doc, selector);
    if (match && isElementVisible(match)) {
      return {
        blocked: true,
        kind: 'captcha',
        reason: 'CAPTCHA verification challenge detected on page.',
        selector
      };
    }
  }

  const bodyText = normalizeWhitespace(doc.body?.textContent ?? '').slice(0, 6000);
  const titleText = normalizeWhitespace(doc.title ?? '');
  const combined = `${titleText} ${bodyText}`;

  for (const pattern of CAPTCHA_TEXT_PATTERNS) {
    if (pattern.test(combined)) {
      return {
        blocked: true,
        kind: 'captcha',
        reason: 'Page requires human verification (CAPTCHA).'
      };
    }
  }

  for (const pattern of RATE_LIMIT_TEXT_PATTERNS) {
    if (pattern.test(titleText) || (bodyText.length < 1500 && pattern.test(bodyText))) {
      return {
        blocked: true,
        kind: 'rate-limit',
        reason: 'Rate limit or temporary access block detected.'
      };
    }
  }

  // Detect blocking login wall: modal/form with password input or explicit authwall URL/text
  const url = doc.location?.href ?? doc.baseURI ?? '';
  if (/\/(authwall|login|signin)\b/i.test(url)) {
    const hasPasswordInput = safeQuerySelector(doc, 'input[type="password"]') !== null;
    if (hasPasswordInput || LOGIN_WALL_TEXT_PATTERNS.some((p) => p.test(combined))) {
      return {
        blocked: true,
        kind: 'login-wall',
        reason: 'Login wall detected; user authentication is required.'
      };
    }
  }

  const blockingDialog = safeQuerySelector(
    doc,
    '[role="dialog"], dialog, .authwall, .login-wall, .paywall-modal'
  );
  if (blockingDialog && isElementVisible(blockingDialog)) {
    const dialogText = normalizeWhitespace(blockingDialog.textContent ?? '');
    const hasPassword = safeQuerySelector(blockingDialog, 'input[type="password"]') !== null;
    if (hasPassword && LOGIN_WALL_TEXT_PATTERNS.some((p) => p.test(dialogText))) {
      return {
        blocked: true,
        kind: 'login-wall',
        reason: 'Blocking sign-in dialog detected.',
        selector: resolveControlSelector(blockingDialog)
      };
    }
  }

  return { blocked: false, kind: null };
}

/**
 * Checks whether the document contains visible end-of-feed markers.
 */
export function detectEndOfFeedMarker(doc: Document): boolean {
  const candidates = safeQuerySelectorAll(
    doc,
    '.end-of-results, .no-more-results, [data-end-of-feed="true"], footer, .feed-status, .pagination-status, p, div'
  );
  for (const el of candidates) {
    if (!isElementVisible(el)) continue;
    if (el.children.length > 3) continue;
    const text = normalizeWhitespace(el.textContent ?? '');
    if (text.length === 0 || text.length > 140) continue;
    if (END_OF_FEED_PATTERNS.some((p) => p.test(text))) {
      return true;
    }
  }
  return false;
}

/**
 * Finds scrollable inner containers that may host paginated/infinite lists.
 */
export function findScrollableContainers(doc: Document): Element[] {
  const results: Element[] = [];
  const all = safeQuerySelectorAll(
    doc,
    '[role="feed"], .feed-container, .scroll-container, .table-scroll, main div, section div, div'
  );
  const seen = new Set<Element>();
  for (const el of all) {
    if (seen.has(el)) continue;
    seen.add(el);
    if (el === doc.body || el === doc.documentElement) continue;
    if (isScrollableElement(el) && isElementVisible(el)) {
      results.push(el);
    }
  }
  return results;
}

/**
 * Extracts active page number from URL query/path or active pagination button.
 */
export function inferCurrentPageNumber(doc: Document): number {
  const href = doc.location?.href ?? doc.baseURI ?? '';
  const queryMatch = href.match(/[?&](?:page|p|pg)=(\d+)/i);
  if (queryMatch?.[1]) {
    const parsed = Number.parseInt(queryMatch[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const pathMatch = href.match(/\/page\/(\d+)\b/i);
  if (pathMatch?.[1]) {
    const parsed = Number.parseInt(pathMatch[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  const activeEl = safeQuerySelector(
    doc,
    '[aria-current="page"], .pagination .active, .pager .active, nav[aria-label*="pagination" i] .active, button.active[data-page], a.active[data-page]'
  );
  if (activeEl) {
    const num = Number.parseInt(normalizeWhitespace(activeEl.textContent ?? ''), 10);
    if (Number.isFinite(num) && num > 0) return num;
  }
  return 1;
}

/**
 * Inspects numbered pagination blocks (1, 2, 3, 4...) and identifies the next page link.
 */
function detectNumberedPagination(
  doc: Document,
  currentPage: number
): { candidate?: PaginationCandidate; totalPages?: number } {
  const containers = safeQuerySelectorAll(
    doc,
    'nav[aria-label*="pag" i], .pagination, .pager, [role="navigation"], .page-numbers'
  );
  const scopeContainers =
    containers.length > 0 ? containers : safeQuerySelectorAll(doc, 'nav, ul, div');

  for (const container of scopeContainers) {
    if (!isElementVisible(container)) continue;
    const items = safeQuerySelectorAll(container, 'a, button, span');
    const numericMap = new Map<number, Element>();
    let detectedActive = currentPage;

    for (const item of items) {
      const text = normalizeWhitespace(item.textContent ?? '');
      if (!/^\d{1,4}$/.test(text)) continue;
      const num = Number.parseInt(text, 10);
      if (num <= 0 || num > 5000) continue;
      numericMap.set(num, item);

      if (
        item.getAttribute('aria-current') === 'page' ||
        item.classList.contains('active') ||
        item.classList.contains('current')
      ) {
        detectedActive = num;
      }
    }

    if (numericMap.size < 2) continue;

    const sortedNums = Array.from(numericMap.keys()).sort((a, b) => a - b);
    // Verify at least two sequential numbers exist to avoid arbitrary number groups
    const hasSequential = sortedNums.some((n, idx) => idx > 0 && n === sortedNums[idx - 1]! + 1);
    if (!hasSequential) continue;

    const maxPage = sortedNums[sortedNums.length - 1];
    const nextNum = detectedActive + 1;
    const nextEl = numericMap.get(nextNum);

    if (nextEl && (nextEl.tagName.toLowerCase() === 'a' || nextEl.tagName.toLowerCase() === 'button')) {
      const disabled = isControlDisabled(nextEl);
      const href = nextEl.getAttribute('href') ?? undefined;
      return {
        totalPages: maxPage,
        candidate: {
          mode: 'numbered-links',
          selector: resolveControlSelector(nextEl),
          label: `Page ${nextNum}`,
          href,
          pageNumber: nextNum,
          confidence: 82,
          disabled
        }
      };
    }

    if (maxPage && detectedActive >= maxPage) {
      return { totalPages: maxPage };
    }
  }

  return {};
}

/**
 * Detects pagination controls, scroll containers, URL patterns, and access gates on a Document.
 */
export function detectPagination(
  doc: Document,
  options: PaginationDetectOptions = {}
): DetectedPagination {
  const candidates: PaginationCandidate[] = [];
  const currentPageNumber = inferCurrentPageNumber(doc);
  const accessGate = detectAccessGate(doc);
  const maxPages = options.maxPages ?? 10;
  const delayMs = options.delayMs ?? 600;

  // 1. Custom user-defined selectors take highest priority
  if (options.nextSelector) {
    const customNext = safeQuerySelector(doc, options.nextSelector);
    if (customNext && isElementVisible(customNext)) {
      candidates.push({
        mode: 'next-button',
        selector: options.nextSelector,
        label: normalizeWhitespace(customNext.textContent ?? '') || 'Custom Next',
        href: customNext.getAttribute('href') ?? undefined,
        confidence: 99,
        disabled: isControlDisabled(customNext)
      });
    }
  }

  if (options.loadMoreSelector) {
    const customLoadMore = safeQuerySelector(doc, options.loadMoreSelector);
    if (customLoadMore && isElementVisible(customLoadMore)) {
      candidates.push({
        mode: 'load-more',
        selector: options.loadMoreSelector,
        label: normalizeWhitespace(customLoadMore.textContent ?? '') || 'Custom Load More',
        confidence: 99,
        disabled: isControlDisabled(customLoadMore)
      });
    }
  }

  // 2. Standard <link rel="next"> or <a rel="next">
  const relNextEls = safeQuerySelectorAll(doc, 'a[rel="next"], button[rel="next"], link[rel="next"]');
  for (const el of relNextEls) {
    const tag = el.tagName.toLowerCase();
    if (tag !== 'link' && !isElementVisible(el)) continue;
    const href = el.getAttribute('href') ?? undefined;
    candidates.push({
      mode: 'next-button',
      selector: resolveControlSelector(el),
      label: normalizeWhitespace(el.textContent ?? '') || 'rel="next"',
      href,
      confidence: tag === 'link' ? 88 : 95,
      disabled: tag !== 'link' && isControlDisabled(el)
    });
  }

  // 3. Interactive buttons and links matching Load More or Next patterns
  const controls = safeQuerySelectorAll(doc, 'a, button');
  for (const el of controls) {
    if (!isElementVisible(el)) continue;
    const text = normalizeWhitespace(el.textContent ?? '');
    const ariaLabel = normalizeWhitespace(el.getAttribute('aria-label') ?? '');
    const title = normalizeWhitespace(el.getAttribute('title') ?? '');
    const href = el.getAttribute('href') ?? undefined;
    const disabled = isControlDisabled(el);

    if (LOAD_MORE_TEXT_PATTERNS.some((p) => p.test(text) || p.test(ariaLabel))) {
      candidates.push({
        mode: 'load-more',
        selector: resolveControlSelector(el),
        label: text || ariaLabel || 'Load More',
        confidence: 91,
        disabled
      });
      continue;
    }

    if (
      NEXT_TEXT_PATTERNS.some((p) => p.test(text)) ||
      NEXT_ARIA_PATTERNS.some((p) => p.test(ariaLabel) || p.test(title))
    ) {
      // Avoid duplicate if rel="next" already added same element
      const selector = resolveControlSelector(el);
      if (!candidates.some((c) => c.selector === selector && c.mode === 'next-button')) {
        candidates.push({
          mode: 'next-button',
          selector,
          label: text || ariaLabel || title || 'Next',
          href,
          confidence: 88,
          disabled
        });
      }
    }
  }

  // 4. Numbered pagination (1, 2, 3, 4)
  const numbered = detectNumberedPagination(doc, currentPageNumber);
  if (numbered.candidate) {
    candidates.push(numbered.candidate);
  }

  // 5. Scrollable inner containers (explicit or auto-detected)
  let detectedScrollSelector: string | undefined;
  if (options.scrollContainerSelector) {
    const explicitContainer = safeQuerySelector(doc, options.scrollContainerSelector);
    if (explicitContainer) {
      detectedScrollSelector = options.scrollContainerSelector;
      candidates.push({
        mode: 'inner-scroll',
        selector: options.scrollContainerSelector,
        label: 'Custom Scroll Container',
        confidence: 96,
        disabled: false
      });
    }
  } else {
    const scrollables = findScrollableContainers(doc);
    if (scrollables.length > 0) {
      const primary = scrollables[0]!;
      detectedScrollSelector = resolveControlSelector(primary);
      candidates.push({
        mode: 'inner-scroll',
        selector: detectedScrollSelector,
        label: 'Inner Scroll Container',
        confidence: 74,
        disabled: false
      });
    }
  }

  // 6. Infinite scroll / feed hint on document
  const hasInfiniteAttr =
    safeQuerySelector(
      doc,
      '[data-infinite-scroll], [data-testid*="infinite"], .infinite-scroll, [role="feed"]'
    ) !== null;
  if (hasInfiniteAttr && !detectedScrollSelector) {
    candidates.push({
      mode: 'infinite-scroll',
      selector: 'window',
      label: 'Window Infinite Scroll',
      confidence: 70,
      disabled: false
    });
  }

  // Pick best active (non-disabled) candidate
  candidates.sort((a, b) => {
    if (a.disabled !== b.disabled) return a.disabled ? 1 : -1;
    return b.confidence - a.confidence;
  });

  const bestActive = candidates.find((c) => !c.disabled);
  const endMarker = detectEndOfFeedMarker(doc);
  const isEndReached =
    endMarker ||
    (candidates.length > 0 && candidates.every((c) => c.disabled)) ||
    (numbered.totalPages !== undefined && currentPageNumber >= numbered.totalPages && !bestActive);

  let strategy: PaginationStrategy;
  if (bestActive) {
    strategy = {
      mode: bestActive.mode,
      selector: bestActive.mode === 'inner-scroll' ? undefined : bestActive.selector,
      scrollContainerSelector:
        bestActive.mode === 'inner-scroll' ? bestActive.selector : detectedScrollSelector,
      startPage: currentPageNumber,
      maxPages,
      delayMs,
      stopOnDuplicateBatch: true,
      confidence: bestActive.confidence
    };
  } else {
    strategy = {
      mode: 'none',
      startPage: currentPageNumber,
      maxPages: 1,
      delayMs,
      stopOnDuplicateBatch: true,
      confidence: 0
    };
  }

  return {
    strategy,
    candidates,
    currentPageNumber,
    totalPagesDetected: numbered.totalPages,
    nextElementSelector: bestActive && bestActive.mode !== 'inner-scroll' ? bestActive.selector : undefined,
    scrollContainerSelector: detectedScrollSelector,
    isEndReached,
    accessGate
  };
}
