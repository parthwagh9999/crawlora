import type {
  CleaningRuleConfig,
  CleaningRuleParams,
  ExtractedCellValue,
  FieldDataType
} from '@/types';
import { normalizeWhitespace, resolveAbsoluteUrl } from '@/utils/dom-utils';

const MISSING_VALUE_TOKENS = new Set([
  '',
  'n/a',
  'na',
  'null',
  'undefined',
  'none',
  'nil',
  'nan',
  '-',
  '--',
  '—',
  '–',
  '?'
]);

const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'yclid',
  '_hsenc',
  '_hsmi',
  'ref_src',
  'ref_url'
]);

const CURRENCY_SYMBOL_TO_CODE: Record<string, string> = {
  $: 'USD',
  '€': 'EUR',
  '£': 'GBP',
  '¥': 'JPY',
  '₹': 'INR',
  '₩': 'KRW',
  '₽': 'RUB',
  '₺': 'TRY',
  '฿': 'THB',
  '₫': 'VND',
  '₪': 'ILS',
  '₱': 'PHP',
  'CHF': 'CHF',
  'C$': 'CAD',
  'A$': 'AUD',
  'NZ$': 'NZD',
  'HK$': 'HKD',
  'S$': 'SGD'
};

const CURRENCY_CODE_TO_SYMBOL: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
  CNY: '¥',
  INR: '₹',
  KRW: '₩',
  CAD: 'C$',
  AUD: 'A$',
  NZD: 'NZ$',
  HKD: 'HK$',
  SGD: 'S$',
  CHF: 'CHF'
};

const COUNTRY_REGION_ALIASES: Record<string, string> = {
  usa: 'United States',
  'u.s.': 'United States',
  'u.s.a.': 'United States',
  'united states': 'United States',
  'united states of america': 'United States',
  uk: 'United Kingdom',
  'u.k.': 'United Kingdom',
  'great britain': 'United Kingdom',
  britain: 'United Kingdom',
  'united kingdom': 'United Kingdom',
  england: 'United Kingdom',
  canada: 'Canada',
  can: 'Canada',
  australia: 'Australia',
  aus: 'Australia',
  germany: 'Germany',
  deutschland: 'Germany',
  deu: 'Germany',
  france: 'France',
  fra: 'France',
  spain: 'Spain',
  espana: 'Spain',
  españa: 'Spain',
  esp: 'Spain',
  italy: 'Italy',
  italia: 'Italy',
  ita: 'Italy',
  netherlands: 'Netherlands',
  nederland: 'Netherlands',
  holland: 'Netherlands',
  nld: 'Netherlands',
  japan: 'Japan',
  jpn: 'Japan',
  india: 'India',
  ind: 'India',
  china: 'China',
  chn: 'China',
  'peoples republic of china': 'China',
  brazil: 'Brazil',
  brasil: 'Brazil',
  bra: 'Brazil',
  mexico: 'Mexico',
  méxico: 'Mexico',
  mex: 'Mexico',
  'south korea': 'South Korea',
  'republic of korea': 'South Korea',
  kor: 'South Korea',
  singapore: 'Singapore',
  sgp: 'Singapore',
  ireland: 'Ireland',
  irl: 'Ireland',
  switzerland: 'Switzerland',
  schweiz: 'Switzerland',
  suisse: 'Switzerland',
  che: 'Switzerland',
  sweden: 'Sweden',
  sverige: 'Sweden',
  swe: 'Sweden',
  norway: 'Norway',
  norge: 'Norway',
  nor: 'Norway'
};

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12
};

export interface ParsedCurrencyResult {
  amount: number | null;
  currencySymbol: string | null;
  currencyCode: string | null;
  formatted: string;
}

export interface UrlNormalizationOptions {
  baseUrl?: string;
  stripTrackingParams?: boolean;
  additionalTrackingParams?: string[];
}

export interface NormalizationContext {
  baseUrl?: string;
  stripTrackingParams?: boolean;
}

/**
 * Checks whether a cell value represents a missing or placeholder value.
 */
export function isMissingValue(value: ExtractedCellValue | undefined): boolean {
  if (value === null || value === undefined) {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isNaN(value);
  }
  if (typeof value === 'boolean') {
    return false;
  }
  const normalized = value.replace(/\s+/g, ' ').trim().toLowerCase();
  return MISSING_VALUE_TOKENS.has(normalized);
}

/**
 * Trims leading and trailing whitespace while preserving internal spacing.
 */
export function trimWhitespace(value: string): string {
  return value.trim();
}

/**
 * Collapses all consecutive whitespace characters (spaces, tabs, newlines) into single spaces.
 */
export function collapseSpaces(value: string): string {
  return normalizeWhitespace(value);
}

/**
 * Strips HTML tags and decodes common HTML entities into clean plain text.
 */
export function stripHtmlTags(value: string): string {
  if (!value) {
    return '';
  }
  const withoutTags = value
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');

  const decoded = withoutTags
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");

  return normalizeWhitespace(decoded);
}

/**
 * Detects whether a raw value can be interpreted as a clean numeric scalar.
 */
export function isNumericValue(value: ExtractedCellValue | undefined): boolean {
  return parseNumericValue(value) !== null;
}

/**
 * Parses a numeric value from strings like "1,420", "(250.5)", "1,299.99", or "42%".
 */
export function parseNumericValue(value: ExtractedCellValue | undefined): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== 'string') {
    return null;
  }

  let text = value.trim();
  if (!text || isMissingValue(text)) {
    return null;
  }

  // Handle accounting negatives like "(1,234.50)"
  let negative = false;
  if (text.startsWith('(') && text.endsWith(')')) {
    negative = true;
    text = text.slice(1, -1).trim();
  }

  // Strip trailing percent sign or common thousands separators
  text = text.replace(/%$/, '').trim();
  // Remove spaces used as thousands separators (e.g. "1 200.50")
  text = text.replace(/(?<=\d)\s+(?=\d{3}\b)/g, '');

  // Handle European decimal comma when there is no dot (e.g. "12,99" or "1.299,50")
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)$/.test(text)) {
    text = text.replace(/\./g, '').replace(',', '.');
  } else if (/^-?\d+(,\d{1,2})$/.test(text) && !text.includes('.')) {
    text = text.replace(',', '.');
  } else {
    text = text.replace(/,/g, '');
  }

  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(text)) {
    return null;
  }

  const parsed = Number(text);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  return negative ? -Math.abs(parsed) : parsed;
}

/**
 * Parses a currency string (e.g., "$1,299.99 ", "USD 49", "€ 89,50") into structured parts.
 */
export function parseCurrencyValue(
  value: ExtractedCellValue | undefined,
  preferredSymbol?: string
): ParsedCurrencyResult {
  if (typeof value === 'number') {
    const symbol = preferredSymbol ?? '$';
    return {
      amount: Number.isFinite(value) ? value : null,
      currencySymbol: symbol,
      currencyCode: CURRENCY_SYMBOL_TO_CODE[symbol] ?? null,
      formatted: Number.isFinite(value) ? `${symbol}${value.toFixed(2)}` : ''
    };
  }
  if (typeof value !== 'string') {
    return { amount: null, currencySymbol: null, currencyCode: null, formatted: '' };
  }

  const trimmed = normalizeWhitespace(value);
  if (!trimmed || isMissingValue(trimmed)) {
    return { amount: null, currencySymbol: null, currencyCode: null, formatted: '' };
  }

  let currencySymbol: string | null = preferredSymbol ?? null;
  let currencyCode: string | null = null;

  const codeMatch = trimmed.match(/\b(USD|EUR|GBP|JPY|CNY|INR|KRW|CAD|AUD|NZD|HKD|SGD|CHF)\b/i);
  if (codeMatch?.[1]) {
    currencyCode = codeMatch[1].toUpperCase();
    currencySymbol = CURRENCY_CODE_TO_SYMBOL[currencyCode] ?? currencySymbol;
  }

  const multiSymbolMatch = trimmed.match(/(C\$|A\$|NZ\$|HK\$|S\$|CHF|[$€£¥₹₩₽₺฿₫₪₱])/);
  if (multiSymbolMatch?.[1]) {
    currencySymbol = multiSymbolMatch[1];
    currencyCode = currencyCode ?? CURRENCY_SYMBOL_TO_CODE[currencySymbol] ?? null;
  }

  const negative =
    (trimmed.startsWith('(') && trimmed.endsWith(')')) || /(?:^|\s)-\s*[$€£¥₹]|\d-$/.test(trimmed) || /^-\d/.test(trimmed);

  const numericChunk = trimmed
    .replace(/\b(USD|EUR|GBP|JPY|CNY|INR|KRW|CAD|AUD|NZD|HKD|SGD|CHF)\b/gi, '')
    .replace(/(C\$|A\$|NZ\$|HK\$|S\$|[$€£¥₹₩₽₺฿₫₪₱])/g, '')
    .replace(/[()]/g, '')
    .replace(/[^\d.,+\-\s]/g, ' ')
    .trim();

  // Extract first plausible number token
  const tokenMatch = numericChunk.match(/[+-]?\d[\d.,\s]*/);
  if (!tokenMatch) {
    return { amount: null, currencySymbol, currencyCode, formatted: '' };
  }

  const parsed = parseNumericValue(tokenMatch[0]);
  if (parsed === null) {
    return { amount: null, currencySymbol, currencyCode, formatted: '' };
  }

  const amount = negative ? -Math.abs(parsed) : parsed;
  const symbolPrefix = currencySymbol ?? '$';
  const absStr = Math.abs(amount).toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2
  });
  const formatted = amount < 0 ? `-${symbolPrefix}${absStr}` : `${symbolPrefix}${absStr}`;

  return {
    amount,
    currencySymbol,
    currencyCode,
    formatted
  };
}

/**
 * Normalizes a currency value according to cleaning parameters.
 * When `stripSymbols` is true (default), returns numeric amount; otherwise returns formatted currency string.
 */
export function normalizeCurrency(
  value: ExtractedCellValue | undefined,
  params?: CleaningRuleParams
): ExtractedCellValue {
  const parsed = parseCurrencyValue(value, params?.currencySymbol);
  if (parsed.amount === null) {
    return typeof value === 'string' ? normalizeWhitespace(value) : (value ?? null);
  }
  const stripSymbols = params?.stripSymbols ?? true;
  if (stripSymbols) {
    return parsed.amount;
  }
  return parsed.formatted;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function formatNormalizedDate(
  year: number,
  month: number,
  day: number,
  format: 'iso' | 'us' | 'eu' = 'iso'
): string {
  if (format === 'us') {
    return `${pad2(month)}/${pad2(day)}/${year}`;
  }
  if (format === 'eu') {
    return `${pad2(day)}/${pad2(month)}/${year}`;
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/**
 * Standardizes dates across ISO, US, EU, and named-month formats into YYYY-MM-DD (or requested format).
 */
export function normalizeDateValue(
  value: ExtractedCellValue | undefined,
  format: 'iso' | 'us' | 'eu' = 'iso'
): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const raw = normalizeWhitespace(String(value));
  if (!raw || isMissingValue(raw)) {
    return null;
  }

  // 1. ISO-like YYYY-MM-DD or YYYY/MM/DD (with optional time suffix)
  const isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return formatNormalizedDate(y, m, d, format);
    }
  }

  // 2. Named month: "Jan 15, 2025" or "January 15 2025"
  const monthFirstMatch = raw.match(
    /^([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i
  );
  if (monthFirstMatch) {
    const monthName = monthFirstMatch[1]?.toLowerCase() ?? '';
    const m = MONTH_NAME_MAP[monthName];
    const d = Number(monthFirstMatch[2]);
    const y = Number(monthFirstMatch[3]);
    if (m && isValidCalendarDate(y, m, d)) {
      return formatNormalizedDate(y, m, d, format);
    }
  }

  // 3. Day first with named month: "15 Jan 2025" or "15-January-2025"
  const dayFirstNamedMatch = raw.match(
    /^(\d{1,2})(?:st|nd|rd|th)?[-\s]+([A-Za-z]+)[-\s,]+(\d{4})$/i
  );
  if (dayFirstNamedMatch) {
    const d = Number(dayFirstNamedMatch[1]);
    const monthName = dayFirstNamedMatch[2]?.toLowerCase() ?? '';
    const m = MONTH_NAME_MAP[monthName];
    const y = Number(dayFirstNamedMatch[3]);
    if (m && isValidCalendarDate(y, m, d)) {
      return formatNormalizedDate(y, m, d, format);
    }
  }

  // 4. Numeric slash/dash dates: MM/DD/YYYY or DD/MM/YYYY or MM-DD-YY
  const slashMatch = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (slashMatch) {
    const first = Number(slashMatch[1]);
    const second = Number(slashMatch[2]);
    let year = Number(slashMatch[3]);
    if (year < 100) {
      year += year >= 70 ? 1900 : 2000;
    }

    let month: number;
    let day: number;
    if (first > 12) {
      day = first;
      month = second;
    } else if (second > 12) {
      month = first;
      day = second;
    } else if (format === 'eu') {
      day = first;
      month = second;
    } else {
      month = first;
      day = second;
    }

    if (isValidCalendarDate(year, month, day)) {
      return formatNormalizedDate(year, month, day, format);
    }
  }

  // 5. Fallback native Date parsing for RFC 2822 / complex timestamps
  const parsedMs = Date.parse(raw);
  if (!Number.isNaN(parsedMs)) {
    const dt = new Date(parsedMs);
    return formatNormalizedDate(
      dt.getUTCFullYear(),
      dt.getUTCMonth() + 1,
      dt.getUTCDate(),
      format
    );
  }

  return raw;
}

/**
 * Normalizes URLs by resolving against baseUrl and optionally stripping tracking query parameters.
 */
export function normalizeUrlValue(
  value: ExtractedCellValue | undefined,
  options: UrlNormalizationOptions = {}
): string {
  if (value === null || value === undefined) {
    return '';
  }
  const raw = String(value).trim();
  if (!raw || isMissingValue(raw)) {
    return '';
  }

  const resolved = resolveAbsoluteUrl(raw, options.baseUrl);
  if (!resolved) {
    return '';
  }

  if (/^(mailto:|tel:|data:|blob:|javascript:)/i.test(resolved)) {
    return resolved;
  }

  if (options.stripTrackingParams === false) {
    return resolved;
  }

  try {
    const url = new URL(resolved);
    const extraParams = new Set(
      (options.additionalTrackingParams ?? []).map((p) => p.toLowerCase())
    );
    const toDelete: string[] = [];
    url.searchParams.forEach((_, key) => {
      const lower = key.toLowerCase();
      if (
        lower.startsWith('utm_') ||
        TRACKING_QUERY_PARAMS.has(lower) ||
        extraParams.has(lower)
      ) {
        toDelete.push(key);
      }
    });
    for (const key of toDelete) {
      url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return resolved;
  }
}

/**
 * Normalizes phone numbers into clean international/NANP representations.
 */
export function normalizePhoneNumber(value: ExtractedCellValue | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  let raw = normalizeWhitespace(String(value));
  if (!raw || isMissingValue(raw)) {
    return '';
  }

  raw = raw.replace(/^tel:\s*/i, '');

  // Preserve extension if present
  let extension = '';
  const extMatch = raw.match(/(?:\s*(?:ext\.?|x)\s*(\d+))$/i);
  if (extMatch?.[1]) {
    extension = ` ext. ${extMatch[1]}`;
    raw = raw.slice(0, extMatch.index).trim();
  }

  const hasLeadingPlus = raw.startsWith('+');
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7) {
    return normalizeWhitespace(String(value));
  }

  if (digits.length === 10 && !hasLeadingPlus) {
    return `+1-${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}${extension}`;
  }
  if (digits.length === 11 && digits.startsWith('1')) {
    return `+1-${digits.slice(1, 4)}-${digits.slice(4, 7)}-${digits.slice(7)}${extension}`;
  }
  if (hasLeadingPlus || digits.length > 10) {
    return `+${digits}${extension}`;
  }
  return `${digits.slice(0, 3)}-${digits.slice(3)}${extension}`;
}

/**
 * Extracts and normalizes the first valid email address from a string or mailto link.
 */
export function extractNormalizedEmail(value: ExtractedCellValue | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  const raw = String(value).replace(/^mailto:/i, '').trim();
  if (!raw || isMissingValue(raw)) {
    return '';
  }
  const match = raw.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return match ? match[0].toLowerCase() : '';
}

/**
 * Extracts a numeric rating value from text such as "4.7 out of 5", "4.5/5", or "92%".
 */
export function extractNumericRating(value: ExtractedCellValue | undefined): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== 'string') {
    return null;
  }
  const raw = normalizeWhitespace(value);
  if (!raw || isMissingValue(raw)) {
    return null;
  }

  const outOfMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:out of|\/)\s*(\d+(?:\.\d+)?)/i);
  if (outOfMatch?.[1]) {
    const score = Number(outOfMatch[1]);
    return Number.isFinite(score) ? score : null;
  }

  const plainMatch = raw.match(/(\d+(?:\.\d+)?)/);
  if (plainMatch?.[1]) {
    const score = Number(plainMatch[1]);
    return Number.isFinite(score) ? score : null;
  }

  return null;
}

/**
 * Normalizes unambiguous country/region names (e.g. "U.S.A." -> "United States", "UK" -> "United Kingdom").
 * Ambiguous inputs are returned trimmed with original text preserved.
 */
export function normalizeCountryRegion(value: ExtractedCellValue | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  const trimmed = normalizeWhitespace(String(value));
  if (!trimmed || isMissingValue(trimmed)) {
    return '';
  }
  const key = trimmed.toLowerCase().replace(/['’]/g, '');
  return COUNTRY_REGION_ALIASES[key] ?? trimmed;
}

/**
 * Applies text casing transformations.
 */
export function transformTextCase(
  value: string,
  mode: 'upper' | 'lower' | 'title' = 'title'
): string {
  if (mode === 'upper') {
    return value.toUpperCase();
  }
  if (mode === 'lower') {
    return value.toLowerCase();
  }
  return value.replace(/\b([a-zA-Z])([a-zA-Z']*)/g, (_, first: string, rest: string) => {
    return `${first.toUpperCase()}${rest.toLowerCase()}`;
  });
}

/**
 * Infers the most likely FieldDataType from a single non-empty value.
 */
export function inferValueDataType(value: ExtractedCellValue): FieldDataType {
  if (typeof value === 'boolean') {
    return 'boolean';
  }
  if (typeof value === 'number') {
    return 'number';
  }
  if (value === null) {
    return 'text';
  }

  const text = normalizeWhitespace(value);
  if (!text || isMissingValue(text)) {
    return 'text';
  }
  if (/^(true|false|yes|no)$/i.test(text)) {
    return 'boolean';
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
    return 'email';
  }
  if (/^(https?:\/\/|www\.)/i.test(text)) {
    return 'url';
  }
  if (
    /(C\$|A\$|NZ\$|HK\$|S\$|[$€£¥₹₩₽₺฿₫₪₱])/.test(text) ||
    /\b(USD|EUR|GBP|JPY|CAD|AUD|INR)\b/i.test(text)
  ) {
    const parsed = parseCurrencyValue(text);
    if (parsed.amount !== null) {
      return 'currency';
    }
  }
  if (isNumericValue(text)) {
    return 'number';
  }
  if (
    /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(text) ||
    /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(text) ||
    /^[A-Za-z]+\s+\d{1,2},?\s+\d{4}$/.test(text)
  ) {
    return 'date';
  }
  if (/^(\+?\d[\d\s().-]{6,}\d)$/.test(text)) {
    return 'phone';
  }
  return 'text';
}

/**
 * Applies a single CleaningRuleConfig to a cell value.
 */
export function applyCleaningRule(
  value: ExtractedCellValue | undefined,
  rule: CleaningRuleConfig,
  context: NormalizationContext = {}
): ExtractedCellValue {
  if (!rule.enabled) {
    return value ?? null;
  }

  const params = rule.params;
  const asString = value === null || value === undefined ? '' : String(value);

  switch (rule.type) {
    case 'trim-whitespace':
      return typeof value === 'string' ? trimWhitespace(value) : (value ?? null);

    case 'collapse-spaces':
      return typeof value === 'string' ? collapseSpaces(value) : (value ?? null);

    case 'strip-html':
      return typeof value === 'string' ? stripHtmlTags(value) : (value ?? null);

    case 'normalize-currency':
      return normalizeCurrency(value, params);

    case 'parse-number': {
      const parsed = parseNumericValue(value);
      return parsed !== null ? parsed : (value ?? null);
    }

    case 'normalize-date': {
      const normalized = normalizeDateValue(value, params?.dateFormat ?? 'iso');
      return normalized !== null ? normalized : null;
    }

    case 'normalize-phone':
      return normalizePhoneNumber(value);

    case 'extract-email': {
      const email = extractNormalizedEmail(value);
      return email || (typeof value === 'string' ? normalizeWhitespace(value) : (value ?? null));
    }

    case 'extract-rating': {
      const rating = extractNumericRating(value);
      return rating !== null ? rating : (value ?? null);
    }

    case 'extract-url':
      return normalizeUrlValue(value, {
        baseUrl: context.baseUrl,
        stripTrackingParams: context.stripTrackingParams ?? true
      });

    case 'regex-replace': {
      if (!params?.pattern) {
        return value ?? null;
      }
      try {
        const regex = new RegExp(params.pattern, params.flags ?? 'g');
        return asString.replace(regex, params.replacement ?? '');
      } catch {
        return value ?? null;
      }
    }

    case 'case-transform':
      return typeof value === 'string'
        ? transformTextCase(value, params?.caseMode ?? 'title')
        : (value ?? null);

    case 'default-value':
      return isMissingValue(value) ? (params?.defaultValue ?? '') : (value ?? null);

    case 'remove-empty-rows':
    case 'deduplicate':
      // Record-level operations handled in cleaner.ts
      return value ?? null;

    default:
      return value ?? null;
  }
}
