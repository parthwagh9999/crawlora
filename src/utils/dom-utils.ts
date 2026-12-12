import type {
  BoundingBox,
  ContainerRegion,
  FieldExtractAttribute
} from '@/types';

/**
 * Safe CSS identifier escaper with fallback for environments where global CSS.escape is absent.
 */
export function cssEscape(value: string): string {
  if (typeof globalThis.CSS !== 'undefined' && typeof globalThis.CSS.escape === 'function') {
    return globalThis.CSS.escape(value);
  }
  return value.replace(/([^\w-])/g, '\\$1');
}

/**
 * Normalizes whitespace by trimming ends and collapsing internal runs of whitespace.
 */
export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Converts an arbitrary header or label string into a safe snake_case field key.
 */
export function slugifyKey(label: string, fallback = 'field'): string {
  const cleaned = normalizeWhitespace(label)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * Safely executes querySelector and returns null if the selector is invalid.
 */
export function safeQuerySelector<T extends Element = Element>(
  root: ParentNode,
  selector: string
): T | null {
  if (!selector || selector.trim().length === 0) {
    return null;
  }
  try {
    return root.querySelector<T>(selector);
  } catch {
    return null;
  }
}

/**
 * Safely executes querySelectorAll and returns an empty array if the selector is invalid.
 */
export function safeQuerySelectorAll<T extends Element = Element>(
  root: ParentNode,
  selector: string
): T[] {
  if (!selector || selector.trim().length === 0) {
    return [];
  }
  try {
    return Array.from(root.querySelectorAll<T>(selector));
  } catch {
    return [];
  }
}

/**
 * Determines whether a DOM element is visually hidden via attributes or computed style.
 * Works reliably in both Chromium and JSDOM test environments.
 */
export function isElementVisible(el: Element): boolean {
  if (el.hasAttribute('hidden')) {
    return false;
  }
  if (el.getAttribute('aria-hidden') === 'true') {
    return false;
  }

  if (el instanceof HTMLElement) {
    if (el.style.display === 'none' || el.style.visibility === 'hidden' || el.style.opacity === '0') {
      return false;
    }
  }

  const view = el.ownerDocument?.defaultView;
  if (view && typeof view.getComputedStyle === 'function') {
    const style = view.getComputedStyle(el);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.opacity === '0'
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Checks whether an element has a scrollable overflow container with scrollable content.
 */
export function isScrollableElement(el: Element): boolean {
  const view = el.ownerDocument?.defaultView;
  if (!view || typeof view.getComputedStyle !== 'function') {
    return false;
  }
  const style = view.getComputedStyle(el);
  const overflowY = style.overflowY;
  const hasScrollStyle = overflowY === 'auto' || overflowY === 'scroll';
  if (!hasScrollStyle) {
    return false;
  }
  return el.scrollHeight > el.clientHeight + 4;
}

/**
 * Computes DOM nesting depth relative to document.body.
 */
export function getElementDepth(el: Element): number {
  let depth = 0;
  let current: Element | null = el;
  while (current && current.tagName.toLowerCase() !== 'body') {
    depth += 1;
    current = current.parentElement;
  }
  return depth;
}

/**
 * Classifies an element's layout region for Main vs Sidebar table scoring.
 */
export function getContainerRegion(el: Element): ContainerRegion {
  if (isScrollableElement(el)) {
    const closestAside = el.closest('aside, [role="complementary"], .sidebar');
    if (closestAside) {
      return 'sidebar';
    }
    return 'scrollable';
  }

  if (el.closest('aside, [role="complementary"], .sidebar, #sidebar')) {
    return 'sidebar';
  }
  if (el.closest('[role="dialog"], dialog, .modal')) {
    return 'modal';
  }
  if (el.closest('header, [role="banner"]')) {
    return 'header';
  }
  if (el.closest('footer, [role="contentinfo"]')) {
    return 'footer';
  }
  if (el.closest('main, [role="main"], article, #main, .main-content')) {
    return 'main';
  }

  return 'unknown';
}

/**
 * Returns a plain BoundingBox object for an element.
 */
export function computeBoundingBox(el: Element): BoundingBox {
  const rect = el.getBoundingClientRect();
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height)
  };
}

/**
 * Resolves a possibly relative URL against baseUrl or document baseURI.
 */
export function resolveAbsoluteUrl(rawUrl: string, baseUrl?: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return '';
  }
  if (/^(data:|blob:|mailto:|tel:|javascript:)/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const base =
      baseUrl ??
      (typeof globalThis.location !== 'undefined' ? globalThis.location.href : undefined);
    if (base) {
      return new URL(trimmed, base).toString();
    }
    return new URL(trimmed).toString();
  } catch {
    return trimmed;
  }
}

/**
 * Filters out dynamic/utility CSS classes that make fragile selectors.
 */
function getStableClasses(el: Element): string[] {
  const classList = Array.from(el.classList);
  return classList
    .filter((cls) => {
      if (!cls || cls.length > 48) return false;
      // Skip utility-like numeric/state classes and hashes
      if (/^(is-|has-|active$|selected$|hover$|focus$)/.test(cls)) return false;
      if (/^[a-z]+-\d+$/.test(cls) && cls.length < 6) return false;
      if (/^css-[a-z0-9]+$/i.test(cls)) return false;
      if (/[:/\[\]]/.test(cls)) return false;
      return true;
    })
    .slice(0, 2);
}

/**
 * Builds a single-element selector segment with nth-of-type disambiguation when needed.
 */
function buildSegment(el: Element): string {
  const tag = el.tagName.toLowerCase();

  const id = el.getAttribute('id');
  if (id && id.trim().length > 0 && !/^\d/.test(id) && !id.includes(':')) {
    return `#${cssEscape(id.trim())}`;
  }

  const testId = el.getAttribute('data-testid') ?? el.getAttribute('data-test');
  if (testId && testId.trim().length > 0) {
    const attrName = el.hasAttribute('data-testid') ? 'data-testid' : 'data-test';
    return `${tag}[${attrName}="${cssEscape(testId.trim())}"]`;
  }

  const stableClasses = getStableClasses(el);
  const classSuffix =
    stableClasses.length > 0
      ? `.${stableClasses.map((c) => cssEscape(c)).join('.')}`
      : '';

  const parent = el.parentElement;
  if (!parent) {
    return `${tag}${classSuffix}`;
  }

  const sameTagSiblings = Array.from(parent.children).filter(
    (child) => child.tagName.toLowerCase() === tag
  );
  if (sameTagSiblings.length === 1) {
    return `${tag}${classSuffix}`;
  }

  const index = sameTagSiblings.indexOf(el) + 1;
  return `${tag}${classSuffix}:nth-of-type(${index})`;
}

/**
 * Generates a unique CSS selector for `el` within `root` (defaults to element's ownerDocument).
 */
export function generateUniqueSelector(
  el: Element,
  root?: Element | Document
): string {
  const scope: ParentNode = root ?? el.ownerDocument ?? document;
  const docBody = el.ownerDocument?.body;

  const segments: string[] = [];
  let current: Element | null = el;

  while (current && current !== root && current !== docBody) {
    const segment = buildSegment(current);
    segments.unshift(segment);

    const candidate = segments.join(' > ');
    const matches = safeQuerySelectorAll(scope, candidate);
    if (matches.length === 1 && matches[0] === el) {
      return candidate;
    }

    // Stop early if segment is an ID selector that uniquely identifies the node
    if (segment.startsWith('#')) {
      const idMatches = safeQuerySelectorAll(scope, segment);
      if (idMatches.length === 1 && idMatches[0] === current) {
        return segments.join(' > ');
      }
    }

    current = current.parentElement;
  }

  return segments.join(' > ') || el.tagName.toLowerCase();
}

/**
 * Generates a relative CSS selector from `ancestor` down to `el`.
 */
export function generateRelativeSelector(el: Element, ancestor: Element): string {
  if (el === ancestor) {
    return ':scope';
  }
  if (!ancestor.contains(el)) {
    return generateUniqueSelector(el);
  }

  const segments: string[] = [];
  let current: Element | null = el;

  while (current && current !== ancestor) {
    segments.unshift(buildSegment(current));
    current = current.parentElement;
  }

  const fullRelative = segments.join(' > ');
  const matches = safeQuerySelectorAll(ancestor, fullRelative);
  if (matches.length === 1 && matches[0] === el) {
    return fullRelative;
  }

  // Try shortest unique suffix
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const suffix = segments.slice(i).join(' > ');
    const suffixMatches = safeQuerySelectorAll(ancestor, suffix);
    if (suffixMatches.length === 1 && suffixMatches[0] === el) {
      return suffix;
    }
  }

  return fullRelative;
}

/**
 * Extracts a normalized string value from an element according to `attribute`.
 * Handles lazy-loaded images (`data-src`, `data-lazy-src`, `srcset`) gracefully.
 */
export function extractElementValue(
  el: Element | null,
  attribute: FieldExtractAttribute,
  dataAttribute?: string
): string {
  if (!el) {
    return '';
  }

  const baseUrl = el.ownerDocument?.baseURI || undefined;

  switch (attribute) {
    case 'text':
      return normalizeWhitespace(el.textContent ?? '');
    case 'innerText':
      if (el instanceof HTMLElement && typeof el.innerText === 'string' && el.innerText.length > 0) {
        return normalizeWhitespace(el.innerText);
      }
      return normalizeWhitespace(el.textContent ?? '');
    case 'href': {
      const anchor =
        el.tagName.toLowerCase() === 'a' ? el : safeQuerySelector(el, 'a[href]');
      const rawHref = anchor?.getAttribute('href') ?? '';
      return rawHref ? resolveAbsoluteUrl(rawHref, baseUrl) : '';
    }
    case 'src': {
      const img =
        el.tagName.toLowerCase() === 'img'
          ? el
          : safeQuerySelector(el, 'img');
      const target = img ?? el;
      const rawSrc =
        target.getAttribute('data-src') ||
        target.getAttribute('data-lazy-src') ||
        target.getAttribute('data-original') ||
        target.getAttribute('src') ||
        '';
      if (rawSrc) {
        return resolveAbsoluteUrl(rawSrc, baseUrl);
      }
      const srcset = target.getAttribute('srcset') ?? '';
      if (srcset) {
        const firstUrl = srcset.split(',')[0]?.trim().split(/\s+/)[0] ?? '';
        return firstUrl ? resolveAbsoluteUrl(firstUrl, baseUrl) : '';
      }
      return '';
    }
    case 'alt':
      return normalizeWhitespace(el.getAttribute('alt') ?? '');
    case 'title':
      return normalizeWhitespace(el.getAttribute('title') ?? '');
    case 'value':
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement
      ) {
        return normalizeWhitespace(el.value);
      }
      return normalizeWhitespace(el.getAttribute('value') ?? '');
    case 'data': {
      if (!dataAttribute) {
        return '';
      }
      const attrName = dataAttribute.startsWith('data-')
        ? dataAttribute
        : `data-${dataAttribute}`;
      return normalizeWhitespace(el.getAttribute(attrName) ?? '');
    }
    case 'outerHTML':
      return el.outerHTML;
    default:
      return normalizeWhitespace(el.textContent ?? '');
  }
}
