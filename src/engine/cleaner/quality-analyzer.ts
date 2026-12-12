import type {
  DataQualitySummary,
  ExtractedCellValue,
  ExtractedRecord,
  FieldDataType,
  FieldQualityMetrics,
  FieldSchema
} from '@/types';
import { inferValueDataType, isMissingValue } from './normalizers';

export interface DetailedDataQualitySummary extends DataQualitySummary {
  missingValueCount: number;
  extractionErrorCount: number;
  completenessPercent: number;
}

export interface QualityAnalysisOptions {
  emptyRowsRemoved?: number;
  duplicateRowsRemoved?: number;
  uniqueFields?: string[];
  evaluatedAt?: number;
}

function normalizeHashCell(value: ExtractedCellValue | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value).replace(/\s+/g, ' ').trim().toLowerCase();
}

function collectFieldDefinitions(
  records: ExtractedRecord[],
  fields?: FieldSchema[]
): Array<{ key: string; name: string; expectedType?: FieldDataType }> {
  if (fields && fields.length > 0) {
    const enabled = fields.filter((f) => f.enabled !== false);
    if (enabled.length > 0) {
      return enabled.map((f) => ({
        key: f.key,
        name: f.name || f.key,
        expectedType: f.dataType
      }));
    }
  }

  const keySet = new Set<string>();
  for (const record of records) {
    for (const key of Object.keys(record.values)) {
      keySet.add(key);
    }
  }

  return Array.from(keySet).map((key) => ({
    key,
    name: key
  }));
}

function detectDominantType(
  typeCounts: Map<FieldDataType, number>
): { dominant: FieldDataType; dominantCount: number; totalTyped: number } {
  let dominant: FieldDataType = 'text';
  let dominantCount = 0;
  let totalTyped = 0;

  for (const [type, count] of typeCounts.entries()) {
    totalTyped += count;
    if (count > dominantCount) {
      dominant = type;
      dominantCount = count;
    }
  }

  return { dominant, dominantCount, totalTyped };
}

function areCompatibleTypes(expected: FieldDataType, actual: FieldDataType): boolean {
  if (expected === actual) {
    return true;
  }
  if (
    (expected === 'currency' && actual === 'number') ||
    (expected === 'number' && actual === 'currency')
  ) {
    return true;
  }
  if ((expected === 'image' && actual === 'url') || (expected === 'url' && actual === 'image')) {
    return true;
  }
  if (expected === 'rating' && actual === 'number') {
    return true;
  }
  return false;
}

/**
 * Evaluates record completeness, missing values, duplicates, extraction warnings,
 * and column type consistency across a dataset.
 */
export function analyzeDataQuality(
  records: ExtractedRecord[],
  fields?: FieldSchema[],
  options: QualityAnalysisOptions = {}
): DetailedDataQualitySummary {
  const evaluatedAt = options.evaluatedAt ?? Date.now();
  const emptyRowsRemoved = options.emptyRowsRemoved ?? 0;
  const columnDefs = collectFieldDefinitions(records, fields);
  const warnings: string[] = [];

  if (records.length === 0) {
    return {
      totalRows: 0,
      validRows: 0,
      emptyRowsRemoved,
      duplicateRowsCount: options.duplicateRowsRemoved ?? 0,
      overallCompleteness: 0,
      completenessPercent: 0,
      qualityScore: emptyRowsRemoved > 0 ? 0 : 100,
      missingValueCount: 0,
      extractionErrorCount: 0,
      fieldMetrics: columnDefs.map((col) => ({
        fieldKey: col.key,
        fieldName: col.name,
        totalCount: 0,
        nonEmptyCount: 0,
        emptyCount: 0,
        uniqueCount: 0,
        completeness: 0,
        inferredType: col.expectedType ?? 'text',
        sampleIssues: []
      })),
      warnings,
      evaluatedAt
    };
  }

  let missingValueCount = 0;
  let extractionErrorCount = 0;
  let flaggedDuplicateCount = 0;
  let unflaggedDuplicateCount = 0;
  let emptyRowCountInBatch = 0;

  const seenFingerprints = new Set<string>();
  const hashKeys =
    options.uniqueFields && options.uniqueFields.length > 0
      ? options.uniqueFields
      : columnDefs.map((c) => c.key);

  for (const record of records) {
    if (record.warnings && record.warnings.length > 0) {
      extractionErrorCount += record.warnings.length;
    }

    const allFieldsMissing =
      columnDefs.length > 0 &&
      columnDefs.every((col) => isMissingValue(record.values[col.key]));
    if (allFieldsMissing) {
      emptyRowCountInBatch += 1;
    }

    if (record.isDuplicate) {
      flaggedDuplicateCount += 1;
    } else if (hashKeys.length > 0) {
      const fingerprint = hashKeys
        .map((k) => `${k}=${normalizeHashCell(record.values[k])}`)
        .join('|');
      if (seenFingerprints.has(fingerprint)) {
        unflaggedDuplicateCount += 1;
      } else {
        seenFingerprints.add(fingerprint);
      }
    }
  }

  const duplicateRowsCount =
    (options.duplicateRowsRemoved ?? 0) + flaggedDuplicateCount + unflaggedDuplicateCount;

  const fieldMetrics: FieldQualityMetrics[] = columnDefs.map((col) => {
    let nonEmptyCount = 0;
    let emptyCount = 0;
    const uniqueValues = new Set<string>();
    const typeCounts = new Map<FieldDataType, number>();
    const sampleIssues: string[] = [];

    for (const record of records) {
      const val = record.values[col.key];
      if (isMissingValue(val)) {
        emptyCount += 1;
      } else {
        nonEmptyCount += 1;
        uniqueValues.add(normalizeHashCell(val));
        const inferred = inferValueDataType(val ?? null);
        typeCounts.set(inferred, (typeCounts.get(inferred) ?? 0) + 1);
      }
    }

    missingValueCount += emptyCount;

    const totalCount = records.length;
    const completeness = totalCount > 0 ? nonEmptyCount / totalCount : 0;
    const { dominant, dominantCount, totalTyped } = detectDominantType(typeCounts);
    const inferredType = totalTyped > 0 ? dominant : (col.expectedType ?? 'text');

    if (emptyCount > 0) {
      sampleIssues.push(`${emptyCount} missing value${emptyCount === 1 ? '' : 's'}`);
    }

    // Flag inconsistent column types when a column has a strong dominant non-text type
    // or contradicts its configured schema type
    if (totalTyped >= 3 && dominant !== 'text') {
      let inconsistentCount = 0;
      for (const [type, count] of typeCounts.entries()) {
        if (!areCompatibleTypes(dominant, type)) {
          inconsistentCount += count;
        }
      }
      if (inconsistentCount > 0 && dominantCount / totalTyped >= 0.5) {
        const msg = `Inconsistent column types in "${col.name}": expected ${dominant}, found ${inconsistentCount} non-conforming value${inconsistentCount === 1 ? '' : 's'}`;
        sampleIssues.push(msg);
        warnings.push(msg);
      }
    } else if (
      col.expectedType &&
      col.expectedType !== 'text' &&
      col.expectedType !== 'html' &&
      totalTyped >= 2
    ) {
      let mismatchCount = 0;
      for (const [type, count] of typeCounts.entries()) {
        if (!areCompatibleTypes(col.expectedType, type)) {
          mismatchCount += count;
        }
      }
      if (mismatchCount > 0) {
        const msg = `Type mismatch in "${col.name}": schema expects ${col.expectedType}, found ${mismatchCount} incompatible value${mismatchCount === 1 ? '' : 's'}`;
        sampleIssues.push(msg);
        warnings.push(msg);
      }
    }

    return {
      fieldKey: col.key,
      fieldName: col.name,
      totalCount,
      nonEmptyCount,
      emptyCount,
      uniqueCount: uniqueValues.size,
      completeness,
      inferredType,
      sampleIssues
    };
  });

  const totalCells = records.length * Math.max(1, columnDefs.length);
  const filledCells = fieldMetrics.reduce((sum, m) => sum + m.nonEmptyCount, 0);
  const overallCompleteness =
    columnDefs.length > 0 ? Math.min(1, Math.max(0, filledCells / totalCells)) : 1;
  const completenessPercent = Math.round(overallCompleteness * 1000) / 10;

  const validRows = Math.max(
    0,
    records.length - emptyRowCountInBatch - flaggedDuplicateCount - unflaggedDuplicateCount
  );

  if (duplicateRowsCount > 0) {
    warnings.push(
      `${duplicateRowsCount} duplicate row${duplicateRowsCount === 1 ? '' : 's'} detected`
    );
  }
  if (extractionErrorCount > 0) {
    warnings.push(
      `${extractionErrorCount} extraction warning${extractionErrorCount === 1 ? '' : 's'} recorded`
    );
  }

  // Composite score (0-100): weighted completeness (65%), uniqueness/non-duplication (20%), type & extraction health (15%)
  const duplicatePenaltyRatio =
    records.length > 0
      ? Math.min(1, (flaggedDuplicateCount + unflaggedDuplicateCount) / records.length)
      : 0;
  const errorPenaltyRatio =
    records.length > 0 ? Math.min(1, extractionErrorCount / records.length) : 0;

  const rawScore =
    overallCompleteness * 65 +
    (1 - duplicatePenaltyRatio) * 20 +
    (1 - errorPenaltyRatio) * 15;
  const qualityScore = Math.round(Math.min(100, Math.max(0, rawScore)));

  return {
    totalRows: records.length,
    validRows,
    emptyRowsRemoved,
    duplicateRowsCount,
    overallCompleteness,
    completenessPercent,
    qualityScore,
    missingValueCount,
    extractionErrorCount,
    fieldMetrics,
    warnings,
    evaluatedAt
  };
}
