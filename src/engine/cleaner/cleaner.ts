import type {
  CleaningRuleConfig,
  ExtractedCellValue,
  ExtractedRecord,
  FieldSchema
} from '@/types';
import {
  applyCleaningRule,
  collapseSpaces,
  isMissingValue,
  normalizeCountryRegion,
  normalizeCurrency,
  normalizeDateValue,
  normalizePhoneNumber,
  normalizeUrlValue
} from './normalizers';
import {
  analyzeDataQuality,
  type DetailedDataQualitySummary
} from './quality-analyzer';

export interface DeduplicationOptions {
  uniqueFields?: string[];
  mode?: 'remove' | 'mark';
  caseSensitive?: boolean;
}

export interface DeduplicationResult {
  records: ExtractedRecord[];
  duplicateCount: number;
  uniqueCount: number;
}

export interface CleanPipelineOptions {
  rules?: CleaningRuleConfig[];
  fields?: FieldSchema[];
  preserveRawValues?: boolean;
  removeEmptyRows?: boolean;
  deduplicate?: boolean;
  deduplicateMode?: 'remove' | 'mark';
  uniqueFields?: string[];
  stripTrackingParams?: boolean;
  normalizeCountries?: boolean;
  baseUrl?: string;
}

export interface CleaningPipelineResult {
  records: ExtractedRecord[];
  removedEmptyCount: number;
  duplicateCount: number;
  rawPreservedCount: number;
  qualitySummary: DetailedDataQualitySummary;
}

/**
 * Computes a fast deterministic 32-bit FNV-1a hex hash for record fingerprinting.
 */
export function computeContentHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function buildRecordFingerprint(
  record: ExtractedRecord,
  uniqueFields?: string[],
  caseSensitive = false
): string {
  const keys =
    uniqueFields && uniqueFields.length > 0
      ? uniqueFields
      : Object.keys(record.values).sort();

  const serialized = keys
    .map((key) => {
      const val = record.values[key];
      const str = val === null || val === undefined ? '' : String(val).replace(/\s+/g, ' ').trim();
      return `${key}:${caseSensitive ? str : str.toLowerCase()}`;
    })
    .join('\x1f');

  return computeContentHash(serialized);
}

/**
 * Removes or flags duplicate records based on configurable unique key fields or full content hashing.
 */
export function deduplicateRecords(
  records: ExtractedRecord[],
  options: DeduplicationOptions = {}
): DeduplicationResult {
  const mode = options.mode ?? 'remove';
  const caseSensitive = options.caseSensitive ?? false;
  const seenHashes = new Set<string>();
  const output: ExtractedRecord[] = [];
  let duplicateCount = 0;

  for (const record of records) {
    const fingerprint = buildRecordFingerprint(
      record,
      options.uniqueFields,
      caseSensitive
    );

    if (seenHashes.has(fingerprint)) {
      duplicateCount += 1;
      if (mode === 'mark') {
        output.push({
          ...record,
          isDuplicate: true
        });
      }
      continue;
    }

    seenHashes.add(fingerprint);
    output.push({
      ...record,
      isDuplicate: false
    });
  }

  return {
    records: output,
    duplicateCount,
    uniqueCount: output.length - (mode === 'mark' ? duplicateCount : 0)
  };
}

/**
 * Strips rows where every field value is missing or empty.
 */
export function removeEmptyRecords(
  records: ExtractedRecord[],
  fields?: FieldSchema[]
): { records: ExtractedRecord[]; removedCount: number } {
  const targetKeys =
    fields && fields.length > 0
      ? fields.filter((f) => f.enabled !== false).map((f) => f.key)
      : undefined;

  const kept: ExtractedRecord[] = [];
  let removedCount = 0;

  for (const record of records) {
    const keys = targetKeys ?? Object.keys(record.values);
    const isEmpty =
      keys.length === 0 || keys.every((key) => isMissingValue(record.values[key]));
    if (isEmpty) {
      removedCount += 1;
    } else {
      kept.push(record);
    }
  }

  return { records: kept, removedCount };
}

/**
 * Creates a sensible default CleaningRuleConfig list inferred from FieldSchema definitions.
 */
export function createDefaultCleaningRules(fields: FieldSchema[] = []): CleaningRuleConfig[] {
  const rules: CleaningRuleConfig[] = [
    {
      id: 'rule-collapse-spaces',
      type: 'collapse-spaces',
      enabled: true,
      targetFields: '*'
    }
  ];

  const currencyFields = fields.filter((f) => f.dataType === 'currency').map((f) => f.key);
  if (currencyFields.length > 0) {
    rules.push({
      id: 'rule-normalize-currency',
      type: 'normalize-currency',
      enabled: true,
      targetFields: currencyFields,
      params: { stripSymbols: true }
    });
  }

  const numberFields = fields
    .filter((f) => f.dataType === 'number' || f.dataType === 'rating')
    .map((f) => f.key);
  if (numberFields.length > 0) {
    rules.push({
      id: 'rule-parse-number',
      type: 'parse-number',
      enabled: true,
      targetFields: numberFields
    });
  }

  const dateFields = fields.filter((f) => f.dataType === 'date').map((f) => f.key);
  if (dateFields.length > 0) {
    rules.push({
      id: 'rule-normalize-date',
      type: 'normalize-date',
      enabled: true,
      targetFields: dateFields,
      params: { dateFormat: 'iso' }
    });
  }

  const phoneFields = fields.filter((f) => f.dataType === 'phone').map((f) => f.key);
  if (phoneFields.length > 0) {
    rules.push({
      id: 'rule-normalize-phone',
      type: 'normalize-phone',
      enabled: true,
      targetFields: phoneFields
    });
  }

  const emailFields = fields.filter((f) => f.dataType === 'email').map((f) => f.key);
  if (emailFields.length > 0) {
    rules.push({
      id: 'rule-extract-email',
      type: 'extract-email',
      enabled: true,
      targetFields: emailFields
    });
  }

  const urlFields = fields
    .filter((f) => f.dataType === 'url' || f.dataType === 'image')
    .map((f) => f.key);
  if (urlFields.length > 0) {
    rules.push({
      id: 'rule-extract-url',
      type: 'extract-url',
      enabled: true,
      targetFields: urlFields
    });
  }

  return rules;
}

/**
 * Preserves original raw cell strings non-destructively before any cleaning mutations.
 */
function ensureRawValuesPreserved(
  record: ExtractedRecord,
  preserveRawValues: boolean
): { rawValues: Record<string, string> | undefined; preserved: boolean } {
  if (!preserveRawValues) {
    return { rawValues: record.rawValues, preserved: false };
  }

  const nextRaw: Record<string, string> = { ...(record.rawValues ?? {}) };
  for (const [key, val] of Object.entries(record.values)) {
    if (nextRaw[key] === undefined) {
      nextRaw[key] = val === null || val === undefined ? '' : String(val);
    }
  }
  return { rawValues: nextRaw, preserved: true };
}

/**
 * Restores raw uncleaned values back into `values` when switching or resetting cleaning rules.
 */
export function restoreRawRecordValues(records: ExtractedRecord[]): ExtractedRecord[] {
  return records.map((record) => {
    if (!record.rawValues) {
      return { ...record, values: { ...record.values } };
    }
    const restored: Record<string, ExtractedCellValue> = { ...record.values };
    for (const [key, rawVal] of Object.entries(record.rawValues)) {
      restored[key] = rawVal;
    }
    return {
      ...record,
      values: restored,
      isDuplicate: false
    };
  });
}

/**
 * Retrieves either the cleaned or original raw display value for a record cell.
 */
export function getRecordCellValue(
  record: ExtractedRecord,
  fieldKey: string,
  mode: 'cleaned' | 'raw' = 'cleaned'
): ExtractedCellValue {
  if (mode === 'raw' && record.rawValues && record.rawValues[fieldKey] !== undefined) {
    return record.rawValues[fieldKey];
  }
  return record.values[fieldKey] ?? null;
}

/**
 * Runs the non-destructive local cleaning pipeline over ExtractedRecord[].
 * Preserves `rawValues`, applies field & global rules, strips empty rows, deduplicates,
 * and computes a full DetailedDataQualitySummary.
 */
export function cleanRecords(
  records: ExtractedRecord[],
  options: CleanPipelineOptions = {}
): CleaningPipelineResult {
  const preserveRawValues = options.preserveRawValues ?? true;
  const rules = options.rules ?? [];
  const enabledRules = rules.filter((r) => r.enabled);
  const stripTrackingParams = options.stripTrackingParams ?? true;
  const shouldRemoveEmpty =
    options.removeEmptyRows ??
    enabledRules.some((r) => r.type === 'remove-empty-rows');
  const shouldDeduplicate =
    options.deduplicate ??
    enabledRules.some((r) => r.type === 'deduplicate');

  const fieldMap = new Map<string, FieldSchema>();
  for (const field of options.fields ?? []) {
    fieldMap.set(field.key, field);
  }

  let rawPreservedCount = 0;

  const transformed: ExtractedRecord[] = records.map((record) => {
    const { rawValues, preserved } = ensureRawValuesPreserved(
      record,
      preserveRawValues
    );
    if (preserved) {
      rawPreservedCount += 1;
    }

    const baseUrl = options.baseUrl ?? record.sourceUrl;
    const nextValues: Record<string, ExtractedCellValue> = { ...record.values };

    for (const key of Object.keys(nextValues)) {
      let current: ExtractedCellValue = nextValues[key] ?? null;
      const fieldDef = fieldMap.get(key);

      // Apply global/targeted pipeline rules
      for (const rule of enabledRules) {
        if (rule.type === 'remove-empty-rows' || rule.type === 'deduplicate') {
          continue;
        }
        if (rule.targetFields === '*' || rule.targetFields.includes(key)) {
          current = applyCleaningRule(current, rule, {
            baseUrl,
            stripTrackingParams
          });
        }
      }

      // Apply per-field rules if defined on FieldSchema
      if (fieldDef?.cleaningRules) {
        for (const fieldRule of fieldDef.cleaningRules) {
          if (fieldRule.enabled) {
            current = applyCleaningRule(current, fieldRule, {
              baseUrl,
              stripTrackingParams
            });
          }
        }
      }

      if (
        options.normalizeCountries &&
        typeof current === 'string' &&
        /country|region|nation/i.test(key)
      ) {
        current = normalizeCountryRegion(current);
      }

      nextValues[key] = current;
    }

    return {
      ...record,
      values: nextValues,
      rawValues
    };
  });

  let working = transformed;
  let removedEmptyCount = 0;
  if (shouldRemoveEmpty) {
    const emptyResult = removeEmptyRecords(working, options.fields);
    working = emptyResult.records;
    removedEmptyCount = emptyResult.removedCount;
  }

  let duplicateCount = 0;
  if (shouldDeduplicate) {
    const dedupResult = deduplicateRecords(working, {
      uniqueFields: options.uniqueFields,
      mode: options.deduplicateMode ?? 'remove'
    });
    working = dedupResult.records;
    duplicateCount = dedupResult.duplicateCount;
  }

  const qualitySummary = analyzeDataQuality(working, options.fields, {
    emptyRowsRemoved: removedEmptyCount,
    duplicateRowsRemoved:
      shouldDeduplicate && (options.deduplicateMode ?? 'remove') === 'remove'
        ? duplicateCount
        : 0,
    uniqueFields: options.uniqueFields
  });

  return {
    records: working,
    removedEmptyCount,
    duplicateCount,
    rawPreservedCount,
    qualitySummary
  };
}

/**
 * Convenience helper to apply quick interactive UI toggles (whitespace, currency, dates, URLs, phones, empty rows, dedup).
 */
export interface QuickCleanToggleConfig {
  trimAndCollapseWhitespace?: boolean;
  normalizeCurrency?: boolean;
  normalizeDates?: boolean;
  normalizeUrls?: boolean;
  stripTrackingParams?: boolean;
  normalizePhones?: boolean;
  normalizeCountries?: boolean;
  removeEmptyRows?: boolean;
  deduplicate?: boolean;
  uniqueFields?: string[];
  fields?: FieldSchema[];
}

export function cleanWithToggles(
  records: ExtractedRecord[],
  toggles: QuickCleanToggleConfig
): CleaningPipelineResult {
  const fields = toggles.fields ?? [];
  const rules: CleaningRuleConfig[] = [];

  if (toggles.trimAndCollapseWhitespace !== false) {
    rules.push({
      id: 'quick-whitespace',
      type: 'collapse-spaces',
      enabled: true,
      targetFields: '*'
    });
  }

  if (toggles.normalizeCurrency) {
    const targets = fields
      .filter((f) => f.dataType === 'currency')
      .map((f) => f.key);
    if (targets.length > 0) {
      rules.push({
        id: 'quick-currency',
        type: 'normalize-currency',
        enabled: true,
        targetFields: targets,
        params: { stripSymbols: true }
      });
    }
  }

  if (toggles.normalizeDates) {
    const targets = fields
      .filter((f) => f.dataType === 'date')
      .map((f) => f.key);
    if (targets.length > 0) {
      rules.push({
        id: 'quick-date',
        type: 'normalize-date',
        enabled: true,
        targetFields: targets,
        params: { dateFormat: 'iso' }
      });
    }
  }

  if (toggles.normalizeUrls) {
    const targets = fields
      .filter((f) => f.dataType === 'url' || f.dataType === 'image')
      .map((f) => f.key);
    if (targets.length > 0) {
      rules.push({
        id: 'quick-url',
        type: 'extract-url',
        enabled: true,
        targetFields: targets
      });
    }
  }

  if (toggles.normalizePhones) {
    const targets = fields
      .filter((f) => f.dataType === 'phone')
      .map((f) => f.key);
    if (targets.length > 0) {
      rules.push({
        id: 'quick-phone',
        type: 'normalize-phone',
        enabled: true,
        targetFields: targets
      });
    }
  }

  // Fallback smart auto-normalization when no explicit FieldSchema is supplied
  if (fields.length === 0 && (toggles.normalizeCurrency || toggles.normalizeDates || toggles.normalizeUrls || toggles.normalizePhones)) {
    const normalized = records.map((record) => {
      const nextRaw = { ...(record.rawValues ?? {}) };
      const nextValues: Record<string, ExtractedCellValue> = { ...record.values };
      for (const [k, v] of Object.entries(nextValues)) {
        if (nextRaw[k] === undefined) {
          nextRaw[k] = v === null || v === undefined ? '' : String(v);
        }
        let cur: ExtractedCellValue = v;
        if (toggles.trimAndCollapseWhitespace !== false && typeof cur === 'string') {
          cur = collapseSpaces(cur);
        }
        if (toggles.normalizeCurrency && typeof cur === 'string' && /[$€£¥₹]|USD|EUR|GBP/i.test(cur)) {
          cur = normalizeCurrency(cur, { stripSymbols: true });
        }
        if (toggles.normalizeDates && typeof cur === 'string' && /date/i.test(k)) {
          cur = normalizeDateValue(cur, 'iso');
        }
        if (toggles.normalizeUrls && typeof cur === 'string' && /^(https?:\/\/|\/)/i.test(cur)) {
          cur = normalizeUrlValue(cur, {
            baseUrl: record.sourceUrl,
            stripTrackingParams: toggles.stripTrackingParams ?? true
          });
        }
        if (toggles.normalizePhones && typeof cur === 'string' && /phone|tel/i.test(k)) {
          cur = normalizePhoneNumber(cur);
        }
        nextValues[k] = cur;
      }
      return { ...record, values: nextValues, rawValues: nextRaw };
    });

    return cleanRecords(normalized, {
      fields,
      rules: [],
      preserveRawValues: true,
      removeEmptyRows: toggles.removeEmptyRows ?? false,
      deduplicate: toggles.deduplicate ?? false,
      uniqueFields: toggles.uniqueFields,
      normalizeCountries: toggles.normalizeCountries
    });
  }

  return cleanRecords(records, {
    fields,
    rules,
    preserveRawValues: true,
    removeEmptyRows: toggles.removeEmptyRows ?? false,
    deduplicate: toggles.deduplicate ?? false,
    uniqueFields: toggles.uniqueFields,
    stripTrackingParams: toggles.stripTrackingParams ?? true,
    normalizeCountries: toggles.normalizeCountries
  });
}
