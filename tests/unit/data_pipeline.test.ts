import ExcelJS from 'exceljs';
import { beforeEach, describe, expect, it } from 'vitest';
import type {
  ExtractedRecord,
  ExtractionConfig,
  FieldSchema,
  WorkflowDefinition
} from '@/types';
import {
  analyzeDataQuality,
  cleanRecords,
  cleanWithToggles,
  collapseSpaces,
  createDefaultCleaningRules,
  deduplicateRecords,
  extractNormalizedEmail,
  extractNumericRating,
  getRecordCellValue,
  isMissingValue,
  normalizeCountryRegion,
  normalizeCurrency,
  normalizeDateValue,
  normalizePhoneNumber,
  normalizeUrlValue,
  parseNumericValue,
  removeEmptyRecords,
  restoreRawRecordValues,
  stripHtmlTags
} from '@/engine/cleaner';
import {
  appendRecordBatch,
  clearAllSessions,
  createSession,
  deleteSession,
  deleteStoredWorkflow,
  enforceSessionRetentionLimit,
  estimateStorageUsage,
  getAppSettings,
  getSession,
  getSessionMetadata,
  getStoredWorkflow,
  listSessionSummaries,
  listStoredWorkflows,
  NexoraDatabase,
  querySessionRecords,
  replaceSessionRecords,
  resetAppSettings,
  resetNexoraStorage,
  saveCustomWorkflow,
  setNexoraDatabaseForTesting,
  STORE_RECORD_BATCHES,
  updateAppSettings,
  updateSessionMetadata
} from '@/storage';
import {
  exportData,
  exportMultiTable,
  generateExportPreview,
  renderExportFilename
} from '@/export';

function makeSampleFields(): FieldSchema[] {
  return [
    {
      id: 'f-name',
      name: 'Product Name',
      key: 'name',
      selector: '.title',
      attribute: 'text',
      dataType: 'text',
      sampleValues: [],
      confidence: 0.95,
      nullable: false,
      enabled: true
    },
    {
      id: 'f-price',
      name: 'Price',
      key: 'price',
      selector: '.price',
      attribute: 'text',
      dataType: 'currency',
      sampleValues: [],
      confidence: 0.95,
      nullable: false,
      enabled: true
    },
    {
      id: 'f-date',
      name: 'Release Date',
      key: 'release_date',
      selector: '.date',
      attribute: 'text',
      dataType: 'date',
      sampleValues: [],
      confidence: 0.9,
      nullable: true,
      enabled: true
    },
    {
      id: 'f-url',
      name: 'Product URL',
      key: 'url',
      selector: 'a',
      attribute: 'href',
      dataType: 'url',
      sampleValues: [],
      confidence: 0.9,
      nullable: true,
      enabled: true
    },
    {
      id: 'f-phone',
      name: 'Support Phone',
      key: 'phone',
      selector: '.phone',
      attribute: 'text',
      dataType: 'phone',
      sampleValues: [],
      confidence: 0.85,
      nullable: true,
      enabled: true
    }
  ];
}

function makeSampleConfig(): ExtractionConfig {
  return {
    id: 'cfg-1',
    name: 'Test Catalog',
    targetUrl: 'https://shop.example.com/catalog',
    containerSelector: '.grid',
    rowSelector: '.card',
    fields: makeSampleFields(),
    pagination: {
      mode: 'next-button',
      selector: '.next',
      maxPages: 5,
      delayMs: 300,
      stopOnDuplicateBatch: true
    },
    deduplicateRows: true,
    waitAfterActionMs: 300,
    timeoutMs: 10000,
    cleaningRules: []
  };
}

function makeRecord(
  id: string,
  rowIndex: number,
  values: ExtractedRecord['values'],
  warnings?: string[]
): ExtractedRecord {
  return {
    id,
    rowIndex,
    pageIndex: 1,
    sourceUrl: 'https://shop.example.com/catalog',
    extractedAt: 1735689600000,
    values,
    warnings
  };
}

describe('NEXORA Data Cleaning & Quality Engine', () => {
  it('normalizes whitespace, HTML, numbers, currency, dates, URLs, phones, emails, ratings, and countries', () => {
    expect(collapseSpaces('  Ultra   HD\t\nMonitor  ')).toBe('Ultra HD Monitor');
    expect(stripHtmlTags('<p>Hello <strong>World</strong> &amp; Co.&nbsp;</p>')).toBe(
      'Hello World & Co.'
    );

    expect(parseNumericValue('1,420')).toBe(1420);
    expect(parseNumericValue('(250.5)')).toBe(-250.5);
    expect(parseNumericValue('42%')).toBe(42);
    expect(parseNumericValue('N/A')).toBeNull();

    expect(normalizeCurrency('$1,299.99 ', { stripSymbols: true })).toBe(1299.99);
    expect(normalizeCurrency('USD 49', { stripSymbols: true })).toBe(49);
    expect(normalizeCurrency('€ 89,50', { stripSymbols: true })).toBe(89.5);
    expect(normalizeCurrency('$1,299.99', { stripSymbols: false })).toBe('$1,299.99');

    expect(normalizeDateValue('Jan 15, 2025', 'iso')).toBe('2025-01-15');
    expect(normalizeDateValue('2025/04/05', 'iso')).toBe('2025-04-05');
    expect(normalizeDateValue('03/25/2025', 'iso')).toBe('2025-03-25');
    expect(normalizeDateValue('25/03/2025', 'iso')).toBe('2025-03-25');

    expect(
      normalizeUrlValue('/item/42?utm_source=newsletter&fbclid=abc&color=blue', {
        baseUrl: 'https://shop.example.com/catalog'
      })
    ).toBe('https://shop.example.com/item/42?color=blue');

    expect(normalizePhoneNumber('(415) 555-0199')).toBe('+1-415-555-0199');
    expect(normalizePhoneNumber('tel:+44 20 7946 0958 ext. 12')).toBe(
      '+442079460958 ext. 12'
    );

    expect(extractNormalizedEmail('Contact: mailto:Support@Nexora.IO')).toBe(
      'support@nexora.io'
    );
    expect(extractNumericRating('4.7 out of 5 stars')).toBe(4.7);

    expect(normalizeCountryRegion('U.S.A.')).toBe('United States');
    expect(normalizeCountryRegion('UK')).toBe('United Kingdom');
    expect(normalizeCountryRegion('CA')).toBe('CA'); // ambiguous kept untouched

    expect(isMissingValue('')).toBe(true);
    expect(isMissingValue('N/A')).toBe(true);
    expect(isMissingValue('—')).toBe(true);
    expect(isMissingValue(0)).toBe(false);
  });

  it('preserves raw values non-destructively, strips empty rows, and deduplicates by unique keys or content hash', () => {
    const fields = makeSampleFields();
    const records: ExtractedRecord[] = [
      makeRecord('r1', 0, {
        name: '  Laptop   Pro ',
        price: '$1,299.99 ',
        release_date: 'Jan 15, 2025',
        url: '/p/laptop?utm_medium=cpc&sku=1',
        phone: '(415) 555-0100'
      }),
      makeRecord('r2', 1, {
        name: 'Laptop Pro',
        price: '$1,299.99',
        release_date: '2025-01-15',
        url: 'https://shop.example.com/p/laptop?sku=1',
        phone: '415-555-0100'
      }),
      makeRecord('r3', 2, {
        name: '   ',
        price: 'N/A',
        release_date: '',
        url: '',
        phone: '-'
      }),
      makeRecord('r4', 3, {
        name: 'Mechanical Keyboard',
        price: 'USD 149',
        release_date: '2025-02-01',
        url: '/p/keyboard',
        phone: ''
      })
    ];

    const rules = createDefaultCleaningRules(fields);
    const cleaned = cleanRecords(records, {
      fields,
      rules,
      preserveRawValues: true,
      removeEmptyRows: true,
      deduplicate: true,
      baseUrl: 'https://shop.example.com/catalog'
    });

    expect(cleaned.removedEmptyCount).toBe(1);
    expect(cleaned.duplicateCount).toBe(1);
    expect(cleaned.records).toHaveLength(2);
    expect(cleaned.records[0]?.values.price).toBe(1299.99);
    expect(cleaned.records[0]?.values.release_date).toBe('2025-01-15');
    expect(cleaned.records[0]?.values.url).toBe(
      'https://shop.example.com/p/laptop?sku=1'
    );
    expect(cleaned.records[0]?.values.phone).toBe('+1-415-555-0100');

    // Verify original raw values were preserved untouched
    expect(cleaned.records[0]?.rawValues?.price).toBe('$1,299.99 ');
    expect(cleaned.records[0]?.rawValues?.name).toBe('  Laptop   Pro ');
    expect(getRecordCellValue(cleaned.records[0]!, 'price', 'raw')).toBe('$1,299.99 ');
    expect(getRecordCellValue(cleaned.records[0]!, 'price', 'cleaned')).toBe(1299.99);

    const restored = restoreRawRecordValues(cleaned.records);
    expect(restored[0]?.values.price).toBe('$1,299.99 ');

    // Deduplication by specific uniqueFields + mark mode
    const marked = deduplicateRecords(
      [
        makeRecord('a', 0, { sku: 'A1', price: 10 }),
        makeRecord('b', 1, { sku: 'A1', price: 12 }),
        makeRecord('c', 2, { sku: 'B2', price: 20 })
      ],
      { uniqueFields: ['sku'], mode: 'mark' }
    );
    expect(marked.duplicateCount).toBe(1);
    expect(marked.uniqueCount).toBe(2);
    expect(marked.records[1]?.isDuplicate).toBe(true);

    // Quick toggles
    const quick = cleanWithToggles(
      [
        makeRecord('q1', 0, {
          title: '  Item  One ',
          price: '$45.00',
          country: 'USA'
        })
      ],
      {
        normalizeCurrency: true,
        normalizeCountries: true
      }
    );
    expect(quick.records[0]?.values.title).toBe('Item One');
    expect(quick.records[0]?.values.price).toBe(45);
    expect(quick.records[0]?.values.country).toBe('United States');

    const emptyCheck = removeEmptyRecords([
      makeRecord('e1', 0, { a: '', b: 'N/A' }),
      makeRecord('e2', 1, { a: 'ok', b: '' })
    ]);
    expect(emptyCheck.removedCount).toBe(1);
    expect(emptyCheck.records).toHaveLength(1);
  });

  it('computes DataQualitySummary with missing values, duplicates, extraction warnings, and inconsistent column types', () => {
    const fields: FieldSchema[] = [
      {
        id: 'f1',
        name: 'Item',
        key: 'item',
        selector: '.item',
        attribute: 'text',
        dataType: 'text',
        sampleValues: [],
        confidence: 1,
        nullable: false,
        enabled: true
      },
      {
        id: 'f2',
        name: 'Amount',
        key: 'amount',
        selector: '.amt',
        attribute: 'text',
        dataType: 'number',
        sampleValues: [],
        confidence: 1,
        nullable: false,
        enabled: true
      }
    ];

    const records: ExtractedRecord[] = [
      makeRecord('1', 0, { item: 'Alpha', amount: 100 }),
      makeRecord('2', 1, { item: 'Beta', amount: 200 }),
      makeRecord('3', 2, { item: 'Gamma', amount: 300 }),
      makeRecord('4', 3, { item: 'Delta', amount: 'not-a-number' }, ['Parse warning']),
      makeRecord('5', 4, { item: 'Alpha', amount: 100 }),
      makeRecord('6', 5, { item: 'Epsilon', amount: '' })
    ];

    const summary = analyzeDataQuality(records, fields);
    expect(summary.totalRows).toBe(6);
    expect(summary.duplicateRowsCount).toBe(1);
    expect(summary.missingValueCount).toBe(1);
    expect(summary.extractionErrorCount).toBe(1);
    expect(summary.validRows).toBe(5);
    expect(summary.completenessPercent).toBeCloseTo((11 / 12) * 100, 1);
    expect(summary.qualityScore).toBeGreaterThan(0);
    expect(summary.qualityScore).toBeLessThanOrEqual(100);

    const amountMetrics = summary.fieldMetrics.find((m) => m.fieldKey === 'amount');
    expect(amountMetrics?.inferredType).toBe('number');
    expect(
      amountMetrics?.sampleIssues.some((issue) =>
        issue.includes('Inconsistent column types')
      )
    ).toBe(true);
  });
});

describe('NEXORA IndexedDB Storage Engine (Chunked Batches & Repositories)', () => {
  let db: NexoraDatabase;

  beforeEach(async () => {
    db = new NexoraDatabase(true);
    setNexoraDatabaseForTesting(db);
    await resetNexoraStorage(db);
  });

  it('chunks large datasets into 250-record batches, supports paged querying, search, and incremental batch appends', async () => {
    const initialRecords: ExtractedRecord[] = Array.from({ length: 620 }, (_, i) =>
      makeRecord(`rec-${i}`, i, {
        name: `Product ${i}`,
        price: 10 + i,
        category: i % 2 === 0 ? 'Audio' : 'Video'
      })
    );

    const session = await createSession(
      {
        id: 'sess-large',
        title: 'Large Catalog',
        url: 'https://shop.example.com/catalog',
        status: 'running',
        config: makeSampleConfig(),
        records: initialRecords
      },
      db
    );

    expect(session.records).toHaveLength(620);
    // 620 / 250 = 3 batches (250 + 250 + 120)
    const batchCount = await db.countStore(STORE_RECORD_BATCHES);
    expect(batchCount).toBe(3);

    // Paged read crossing batch boundary 0 -> 1 (indices 240..269)
    const page = await querySessionRecords(
      'sess-large',
      { offset: 240, limit: 30 },
      db
    );
    expect(page.totalRecords).toBe(620);
    expect(page.records).toHaveLength(30);
    expect(page.records[0]?.id).toBe('rec-240');
    expect(page.records[29]?.id).toBe('rec-269');
    expect(page.hasMore).toBe(true);

    // Append 150 more records: should top up batch #2 (120 -> 250) and create batch #3 (20)
    const extra = Array.from({ length: 150 }, (_, i) =>
      makeRecord(`rec-${620 + i}`, 620 + i, {
        name: `Special Gadget ${i}`,
        price: 999,
        category: 'Gadget'
      })
    );
    const appended = await appendRecordBatch(
      'sess-large',
      extra,
      { status: 'completed' },
      db
    );
    expect(appended.totalRecords).toBe(770);
    expect(appended.batchCount).toBe(4);

    // Search query across stored records
    const searchRes = await querySessionRecords(
      'sess-large',
      { search: 'Special Gadget 14', offset: 0, limit: 20 },
      db
    );
    expect(searchRes.totalMatched).toBeGreaterThanOrEqual(11); // 14, 140..149
    expect(searchRes.records[0]?.values.category).toBe('Gadget');

    // Update metadata without touching batches
    const updatedMeta = await updateSessionMetadata(
      'sess-large',
      { title: 'Renamed Catalog' },
      db
    );
    expect(updatedMeta?.title).toBe('Renamed Catalog');

    const loaded = await getSession('sess-large', db);
    expect(loaded?.title).toBe('Renamed Catalog');
    expect(loaded?.records).toHaveLength(770);

    // Replace records (e.g. after cleaning shrinks dataset)
    await replaceSessionRecords('sess-large', initialRecords.slice(0, 100), {}, db);
    const metaAfterReplace = await getSessionMetadata('sess-large', db);
    expect(metaAfterReplace?.recordCount).toBe(100);
    expect(metaAfterReplace?.batchCount).toBe(1);
    expect(await db.countStore(STORE_RECORD_BATCHES)).toBe(1);
  });

  it('manages session summaries, retention limits, deletion, workflows, storage usage, and settings', async () => {
    for (let i = 1; i <= 4; i += 1) {
      const s = await createSession(
        {
          id: `s-${i}`,
          title: `Session ${i}`,
          url: `https://site${i}.example.com`,
          status: 'completed',
          config: makeSampleConfig(),
          records: [makeRecord(`r-${i}`, 0, { name: `Row ${i}` })]
        },
        db
      );
      await db.put('sessions', {
        ...(await getSessionMetadata(s.id, db))!,
        updatedAt: i * 1000
      });
    }

    const summaries = await listSessionSummaries({}, db);
    expect(summaries.map((s) => s.id)).toEqual(['s-4', 's-3', 's-2', 's-1']);

    const deletedCount = await enforceSessionRetentionLimit(2, db);
    expect(deletedCount).toBe(2);
    expect((await listSessionSummaries({}, db)).map((s) => s.id)).toEqual([
      's-4',
      's-3'
    ]);

    const wf: WorkflowDefinition = {
      id: 'custom-wf-1',
      name: 'Custom Prices',
      description: 'Extract prices',
      category: 'custom',
      isBuiltIn: false,
      version: '1.0.0',
      urlPatterns: ['*://*.example.com/*'],
      tags: ['prices'],
      config: {
        containerSelector: '.list',
        rowSelector: '.item',
        fields: makeSampleFields(),
        pagination: { mode: 'none', maxPages: 1, delayMs: 0, stopOnDuplicateBatch: true },
        deduplicateRows: true,
        waitAfterActionMs: 200,
        timeoutMs: 5000,
        cleaningRules: []
      },
      steps: [],
      defaultExportFormat: 'xlsx',
      createdAt: 1000,
      updatedAt: 1000
    };
    await saveCustomWorkflow(wf, db);
    expect((await getStoredWorkflow('custom-wf-1', db))?.name).toBe('Custom Prices');
    expect(await listStoredWorkflows(db)).toHaveLength(1);

    const usage = await estimateStorageUsage(db);
    expect(usage.backend).toBe('memory');
    expect(usage.sessionCount).toBe(2);
    expect(usage.totalRecords).toBe(2);
    expect(usage.workflowCount).toBe(1);
    expect(usage.estimatedBytes).toBeGreaterThan(0);

    expect(await deleteSession('s-4', db)).toBe(true);
    expect(await getSession('s-4', db)).toBeNull();
    expect(await deleteStoredWorkflow('custom-wf-1', db)).toBe(true);

    await clearAllSessions(db);
    expect(await listSessionSummaries({}, db)).toHaveLength(0);

    // Settings repository
    const defaults = await getAppSettings(db);
    expect(defaults.defaultExportFormat).toBe('csv');
    const updated = await updateAppSettings(
      { theme: 'dark', defaultExportFormat: 'xlsx', defaultMaxPages: 25 },
      db
    );
    expect(updated.theme).toBe('dark');
    expect(updated.defaultExportFormat).toBe('xlsx');
    expect(updated.defaultMaxPages).toBe(25);

    const reset = await resetAppSettings(db);
    expect(reset.theme).toBe('system');
    expect(reset.defaultExportFormat).toBe('csv');
  });
});

describe('NEXORA 8-Format Export Engine', () => {
  const fields: FieldSchema[] = [
    {
      id: 'f1',
      name: 'Product Name',
      key: 'name',
      selector: '.name',
      attribute: 'text',
      dataType: 'text',
      sampleValues: [],
      confidence: 1,
      nullable: false,
      enabled: true
    },
    {
      id: 'f2',
      name: 'Price',
      key: 'price',
      selector: '.price',
      attribute: 'text',
      dataType: 'currency',
      sampleValues: [],
      confidence: 1,
      nullable: false,
      enabled: true
    },
    {
      id: 'f3',
      name: 'Release Date',
      key: 'release_date',
      selector: '.date',
      attribute: 'text',
      dataType: 'date',
      sampleValues: [],
      confidence: 1,
      nullable: true,
      enabled: true
    },
    {
      id: 'f4',
      name: '1st Notes',
      key: '1st notes',
      selector: '.notes',
      attribute: 'text',
      dataType: 'text',
      sampleValues: [],
      confidence: 0.9,
      nullable: true,
      enabled: true
    }
  ];

  const records: ExtractedRecord[] = [
    {
      id: 'row-1',
      rowIndex: 0,
      pageIndex: 1,
      sourceUrl: 'https://shop.example.com/deals',
      extractedAt: 1736899200000,
      values: {
        name: 'Pro "Studio" Mic, MK2',
        price: 249.5,
        release_date: '2025-01-15',
        '1st notes': 'Includes shock mount | Pop filter & <cable>'
      },
      rawValues: {
        name: '  Pro "Studio" Mic, MK2  ',
        price: '$249.50',
        release_date: 'Jan 15, 2025',
        '1st notes': 'Includes shock mount | Pop filter & <cable>'
      }
    },
    {
      id: 'row-2',
      rowIndex: 1,
      pageIndex: 1,
      sourceUrl: 'https://shop.example.com/deals',
      extractedAt: 1736899200000,
      values: {
        name: 'USB-C Dock',
        price: 89,
        release_date: '2025-02-20',
        '1st notes': 'Multi-port hub'
      },
      rawValues: {
        name: 'USB-C Dock',
        price: '$89',
        release_date: 'Feb 20, 2025',
        '1st notes': 'Multi-port hub'
      }
    }
  ];

  it('renders custom filename templates and generates live previews synchronously', () => {
    const filename = renderExportFilename('{domain}_{name}_{date}', 'xlsx', {
      domain: 'www.shop.example.com',
      name: 'Top Deals/2025',
      now: new Date('2025-03-01T10:00:00Z')
    });
    expect(filename).toBe('shop.example.com_Top_Deals_2025_2025-03-01.xlsx');

    const csvPreview = generateExportPreview(
      records,
      fields,
      {
        format: 'csv',
        filename: 'preview',
        includeHeaders: true,
        selectedFields: ['name', 'price']
      },
      1
    );
    expect(csvPreview.previewedRows).toBe(1);
    expect(csvPreview.totalRows).toBe(2);
    expect(csvPreview.columnNames).toEqual(['Product Name', 'Price']);
    expect(csvPreview.previewText).toContain('"Pro ""Studio"" Mic, MK2",249.5');

    const xlsxPreview = generateExportPreview(records, fields, {
      format: 'xlsx',
      filename: 'sheet',
      includeHeaders: true,
      xlsxSheetName: 'Deals'
    });
    expect(xlsxPreview.sheetSummary?.sheetName).toBe('Deals');
    expect(xlsxPreview.sheetSummary?.frozenHeader).toBe(true);
    expect(xlsxPreview.sheetSummary?.autoFilter).toBe(true);
  });

  it('exports CSV (BOM + delimiter + RFC 4180), TSV, TXT, JSON, HTML, XML, and Markdown accurately', async () => {
    // 1. CSV with UTF-8 BOM and semicolon delimiter
    const csv = await exportData(records, fields, {
      format: 'csv',
      filename: '{domain}_deals',
      includeHeaders: true,
      delimiter: ';',
      bomForUtf8: true
    });
    expect(typeof csv.data).toBe('string');
    expect((csv.data as string).startsWith('\uFEFF')).toBe(true);
    expect(csv.data).toContain('Product Name;Price;Release Date;1st Notes');
    expect(csv.data).toContain('"Pro ""Studio"" Mic, MK2";249.5;2025-01-15');

    // 2. TSV
    const tsv = await exportData(records, fields, {
      format: 'tsv',
      filename: 'deals',
      includeHeaders: true
    });
    expect(tsv.filename).toBe('deals.tsv');
    expect(tsv.data).toContain('Product Name\tPrice\tRelease Date\t1st Notes');

    // 3. TXT (labeled & table modes)
    const txtLabeled = await exportData(records, fields, {
      format: 'txt',
      filename: 'deals',
      includeHeaders: true,
      txtLayout: 'labeled',
      includeMetadata: true
    });
    expect(txtLabeled.data).toContain('--- Record 1 ---');
    expect(txtLabeled.data).toContain('Source URL: https://shop.example.com/deals');

    // 4. JSON (plain array vs structured with metadata + selected records + raw mode)
    const jsonPlain = await exportData(records, fields, {
      format: 'json',
      filename: 'deals',
      includeHeaders: true,
      includeMetadata: false,
      selectedRecordIds: ['row-2'],
      valueMode: 'raw'
    });
    const parsedPlain = JSON.parse(jsonPlain.data as string) as Array<Record<string, unknown>>;
    expect(parsedPlain).toHaveLength(1);
    expect(parsedPlain[0]?.price).toBe('$89');

    const jsonMeta = await exportData(records, fields, {
      format: 'json',
      filename: 'deals',
      includeHeaders: true,
      includeMetadata: true
    });
    const parsedMeta = JSON.parse(jsonMeta.data as string) as {
      sourceUrl: string;
      rowCount: number;
      fields: unknown[];
      records: unknown[];
    };
    expect(parsedMeta.sourceUrl).toBe('https://shop.example.com/deals');
    expect(parsedMeta.rowCount).toBe(2);
    expect(parsedMeta.fields).toHaveLength(4);
    expect(parsedMeta.records).toHaveLength(2);

    // 5. HTML
    const html = await exportData(records, fields, {
      format: 'html',
      filename: 'deals',
      includeHeaders: true,
      htmlTitle: 'Audio & Studio Deals',
      includeMetadata: true
    });
    expect(html.data).toContain('<!DOCTYPE html>');
    expect(html.data).toContain('&lt;cable&gt;');
    expect(html.data).toContain('Audio &amp; Studio Deals');

    // 6. XML (sanitizes tags starting with digit and escapes entities)
    const xml = await exportData(records, fields, {
      format: 'xml',
      filename: 'deals',
      includeHeaders: true,
      xmlRootElement: 'catalog',
      xmlRowElement: 'item',
      includeMetadata: true
    });
    expect(xml.data).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml.data).toContain('<_1st_notes>Includes shock mount | Pop filter &amp; &lt;cable&gt;</_1st_notes>');

    // 7. Markdown (escapes pipe characters cleanly)
    const md = await exportData(records, fields, {
      format: 'md',
      filename: 'deals',
      includeHeaders: true,
      includeMetadata: true
    });
    expect(md.data).toContain('| Product Name | Price | Release Date | 1st Notes |');
    expect(md.data).toContain('Includes shock mount \\| Pop filter & <cable>');
  });

  it('generates valid single-sheet and multi-sheet XLSX workbooks and round-trips cleanly through ExcelJS', async () => {
    const singleArtifact = await exportData(records, fields, {
      format: 'xlsx',
      filename: '{domain}_catalog',
      includeHeaders: true,
      xlsxSheetName: 'Catalog',
      xlsxAutoFilter: true,
      xlsxFreezeHeader: true,
      includeMetadata: true
    });

    expect(singleArtifact.success).toBe(true);
    expect(singleArtifact.data).toBeInstanceOf(Uint8Array);
    expect(singleArtifact.byteSize).toBeGreaterThan(1000);

    // Round-trip parse generated .xlsx back through ExcelJS!
    const roundTripWorkbook = new ExcelJS.Workbook();
    const singleBytes = singleArtifact.data as Uint8Array;
    await roundTripWorkbook.xlsx.load(
      singleBytes.buffer.slice(
        singleBytes.byteOffset,
        singleBytes.byteOffset + singleBytes.byteLength
      ) as ArrayBuffer
    );

    const catalogSheet = roundTripWorkbook.getWorksheet('Catalog');
    expect(catalogSheet).toBeDefined();
    expect(roundTripWorkbook.getWorksheet('Metadata')).toBeDefined();

    // Check frozen header view and autoFilter
    expect(catalogSheet?.views?.[0]).toMatchObject({
      state: 'frozen',
      ySplit: 1
    });
    expect(catalogSheet?.autoFilter).toBeDefined();

    // Check bold styled header row
    const headerRow = catalogSheet?.getRow(1);
    expect(headerRow?.getCell(1).value).toBe('Product Name');
    expect(headerRow?.getCell(1).font?.bold).toBe(true);

    // Check real typed cells (number & Date preserved!)
    const dataRow1 = catalogSheet?.getRow(2);
    expect(dataRow1?.getCell(1).value).toBe('Pro "Studio" Mic, MK2');
    expect(dataRow1?.getCell(2).value).toBe(249.5);
    expect(typeof dataRow1?.getCell(2).value).toBe('number');
    expect(dataRow1?.getCell(3).value).toBeInstanceOf(Date);
    expect((dataRow1?.getCell(3).value as Date).toISOString().slice(0, 10)).toBe(
      '2025-01-15'
    );

    // Check column widths clamped reasonably
    const col1Width = catalogSheet?.getColumn(1).width ?? 0;
    expect(col1Width).toBeGreaterThanOrEqual(10);
    expect(col1Width).toBeLessThanOrEqual(52);

    // Multi-table workbook with duplicate/long/forbidden worksheet characters
    const multiWorkbookArtifacts = await exportMultiTable(
      [
        {
          name: 'Primary: Products/2025 * Very Long Sheet Name Exceeding Limit',
          records: [records[0]!],
          fields
        },
        {
          name: 'Primary: Products/2025 * Very Long Sheet Name Exceeding Limit',
          records: [records[1]!],
          fields
        }
      ],
      {
        format: 'xlsx',
        filename: 'multi_tables',
        includeHeaders: true,
        combineMode: 'single-workbook'
      }
    );

    expect(multiWorkbookArtifacts).toHaveLength(1);
    const multiWb = new ExcelJS.Workbook();
    const multiBytes = multiWorkbookArtifacts[0]!.data as Uint8Array;
    await multiWb.xlsx.load(
      multiBytes.buffer.slice(
        multiBytes.byteOffset,
        multiBytes.byteOffset + multiBytes.byteLength
      ) as ArrayBuffer
    );
    expect(multiWb.worksheets).toHaveLength(2);
    expect(multiWb.worksheets[0]?.name.length).toBeLessThanOrEqual(31);
    expect(multiWb.worksheets[1]?.name).not.toBe(multiWb.worksheets[0]?.name);

    // Separate files mode
    const separateCsvs = await exportMultiTable(
      [
        { name: 'Table A', records: [records[0]!], fields },
        { name: 'Table B', records: [records[1]!], fields }
      ],
      {
        format: 'csv',
        filename: '{table}_export',
        includeHeaders: true,
        combineMode: 'separate-files'
      }
    );
    expect(separateCsvs).toHaveLength(2);
    expect(separateCsvs[0]?.filename).toBe('Table_A_export.csv');
    expect(separateCsvs[1]?.filename).toBe('Table_B_export.csv');
  });
});
