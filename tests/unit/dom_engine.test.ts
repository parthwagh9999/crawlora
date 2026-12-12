import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ExtractionConfig } from '@/types';
import {
  extractJsonLdBlocks,
  extractMicrodataBlocks,
  extractOpenGraphAndMetaBlocks,
  extractRdfaBlocks,
  extractStructuredData,
  extractUnstructuredEntities,
  validateStructuredDataAgainstDom,
  detectAccessGates
} from '@/engine/detector/structured-data';
import {
  detectPaginationSignals,
  inspectPage
} from '@/engine/detector/page-recognizer';

const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom') as {
  JSDOM: new (
    html: string,
    options?: { url?: string; runScripts?: string }
  ) => { window: Window & typeof globalThis };
};
import { findTables } from '@/engine/table-finder';
import {
  extractRecordsFromDocument,
  extractRecordsFromStructuredData,
  extractUnstructuredRecords,
  startChunkedExtraction
} from '@/engine/extractor';
import {
  clearOverlays,
  getOverlayHostElement,
  highlightElementsBySelector,
  showTableOverlays
} from '@/engine/overlay-ui';
import {
  buildPickerSelectionResult,
  classifyElementBadge,
  startElementPicker,
  stopElementPicker
} from '@/engine/element-picker';
import { handleNexoraContentMessage } from '@/content/index';

const FIXTURES_DIR = resolve(process.cwd(), 'tests/fixtures');

function loadFixtureDom(filename: string, url?: string): InstanceType<typeof JSDOM> {
  const html = readFileSync(resolve(FIXTURES_DIR, filename), 'utf8');
  return new JSDOM(html, {
    url: url ?? `https://fixtures.nexora.local/${filename}`,
    runScripts: 'dangerously'
  });
}

describe('Automatic Table Finder (tables_multi.html)', () => {
  it('detects HTML, headerless, colspan/rowspan, CSS Grid, Flexbox, ARIA, scrollable, expandable, 1200-row, and sidebar tables', () => {
    const dom = loadFixtureDom('tables_multi.html');
    const doc = dom.window.document;

    const tables = findTables(doc, { includeHidden: false, maxPreviewRows: 5 });
    expect(tables.length).toBe(11);

    const bySelectorId = (id: string) =>
      tables.find((t) => t.selector.includes(`#${id}`));

    const standard = bySelectorId('standard-accounts-table');
    expect(standard).toBeDefined();
    expect(standard?.sourceKind).toBe('html-table');
    expect(standard?.rowCount).toBe(5);
    expect(standard?.columnCount).toBe(5);
    expect(standard?.hiddenColumnCount).toBe(2);
    expect(standard?.hiddenColumns).toEqual(['Internal Token', 'Audit Flag']);
    expect(standard?.duplicateRowCount).toBe(1);
    expect(standard?.emptyCellCount).toBeGreaterThan(0);
    expect(standard?.nestedLinkCount).toBeGreaterThanOrEqual(5);
    expect(standard?.embeddedImageCount).toBeGreaterThanOrEqual(4);
    expect(standard?.region).toBe('main');
    expect(standard?.confidenceLevel).toBe('High');

    // Including hidden columns exposes all 7 columns
    const tablesWithHidden = findTables(doc, { includeHidden: true });
    const standardHidden = tablesWithHidden.find((t) =>
      t.selector.includes('#standard-accounts-table')
    );
    expect(standardHidden?.columnCount).toBe(7);

    const headerless = bySelectorId('headerless-table');
    expect(headerless?.sourceKind).toBe('headerless-table');
    expect(headerless?.hasHeaders).toBe(false);
    expect(headerless?.rowCount).toBe(4);
    expect(headerless?.columnCount).toBe(4);
    expect(headerless?.fields.map((f) => f.name)).toEqual([
      'Column 1',
      'Column 2',
      'Column 3',
      'Column 4'
    ]);

    const colspan = bySelectorId('colspan-rowspan-table');
    expect(colspan?.hasColspanOrRowspan).toBe(true);
    expect(colspan?.rowCount).toBe(4);
    expect(colspan?.columnCount).toBe(6);
    expect(colspan?.fields.map((f) => f.name)).toEqual([
      'Region',
      'Segment',
      'Q1 2026 - Revenue',
      'Q1 2026 - Orders',
      'Q2 2026 - Revenue',
      'Q2 2026 - Orders'
    ]);
    // Verify rowspan propagated North America & Europe to second sub-rows
    expect(colspan?.previewRows[1]?.region).toBe('North America');
    expect(colspan?.previewRows[3]?.region).toBe('Europe');

    const cssGrid = bySelectorId('css-grid-table');
    expect(cssGrid?.sourceKind).toBe('css-grid');
    expect(cssGrid?.rowCount).toBe(4);
    expect(cssGrid?.columnCount).toBe(4);
    expect(cssGrid?.fields.map((f) => f.name)).toEqual([
      'Service',
      'Owner',
      'P95 Latency',
      'SLA'
    ]);

    const flexbox = bySelectorId('flexbox-table');
    expect(flexbox?.sourceKind).toBe('flexbox');
    expect(flexbox?.rowCount).toBe(4);
    expect(flexbox?.columnCount).toBe(4);
    expect(flexbox?.fields.map((f) => f.name)).toEqual([
      'SKU',
      'Warehouse',
      'On Hand',
      'Reorder Point'
    ]);

    const ariaTable = bySelectorId('aria-role-table');
    expect(ariaTable?.sourceKind).toBe('aria-table');
    expect(ariaTable?.rowCount).toBe(3);
    expect(ariaTable?.columnCount).toBe(4);

    const ariaGrid = bySelectorId('aria-role-grid');
    expect(ariaGrid?.sourceKind).toBe('aria-grid');
    expect(ariaGrid?.rowCount).toBe(3);
    expect(ariaGrid?.columnCount).toBe(4);

    const scrollable = bySelectorId('scrollable-invoice-table');
    expect(scrollable?.isScrollable).toBe(true);
    expect(scrollable?.rowCount).toBe(25);
    expect(scrollable?.fields.find((f) => f.key === 'amount')?.dataType).toBe('currency');
    expect(scrollable?.fields.find((f) => f.key === 'issued')?.dataType).toBe('date');

    const expandable = bySelectorId('expandable-table');
    expect(expandable?.hasExpandableRows).toBe(true);
    expect(expandable?.rowCount).toBe(3);
    expect(expandable?.expandControlSelector).toBeDefined();

    const large = bySelectorId('large-1200-table');
    expect(large?.rowCount).toBe(1200);
    expect(large?.columnCount).toBe(6);
    expect(large?.confidenceLevel).toBe('High');

    const sidebar = bySelectorId('sidebar-mini-table');
    expect(sidebar?.region).toBe('sidebar');
    expect(sidebar!.confidence).toBeLessThan(large!.confidence);
    expect(sidebar!.confidence).toBeLessThan(standard!.confidence);
  });
});

describe('Page Inspector & Structured Data (ecommerce_catalog.html & directory_reviews.html)', () => {
  it('inspects ecommerce_catalog.html: category, layout, 24 product cards, JSON-LD, OG tags, pagination & explanations', () => {
    const dom = loadFixtureDom(
      'ecommerce_catalog.html',
      'https://shop.nexora.local/ecommerce_catalog.html?page=1'
    );
    const doc = dom.window.document;

    const result = inspectPage(doc);
    expect(result.domain).toBe('shop.nexora.local');
    expect(result.category).toBe('e-commerce');
    expect(result.layoutType).toBe('product-listing');
    expect(result.isPartialInspection).toBe(false);

    expect(result.repeatingGroups.length).toBeGreaterThanOrEqual(1);
    const productGroup = result.repeatingGroups[0]!;
    expect(productGroup.itemCount).toBe(24);
    expect(result.fieldCandidates).toEqual(
      expect.arrayContaining(['name', 'price', 'rating', 'reviews', 'image', 'url'])
    );

    const jsonLd = result.structuredData.filter((b) => b.format === 'json-ld');
    const og = result.structuredData.filter((b) => b.format === 'open-graph');
    expect(jsonLd.length).toBe(1);
    expect(jsonLd[0]?.itemCount).toBe(24);
    expect(og.length).toBe(1);

    expect(result.structuredDataValidation.length).toBeGreaterThan(0);
    expect(result.structuredDataValidation[0]?.isConsistentWithDom).toBe(true);

    expect(result.detectedPagination?.mode).toBe('next-button');
    expect(result.detectedPagination?.selector).not.toContain(':nth-of-type');

    // Verify page-1 next selector continues to match on ?page=2 where Previous becomes an <a>
    const page2Dom = loadFixtureDom(
      'ecommerce_catalog.html',
      'https://shop.nexora.local/ecommerce_catalog.html?page=2'
    );
    const page2Next = page2Dom.window.document.querySelector(
      result.detectedPagination!.selector!
    );
    expect(page2Next).not.toBeNull();
    expect(page2Next?.getAttribute('href')).toContain('page=3');

    expect(result.explanationBullets.some((b) => b.includes('Website recognized'))).toBe(true);
    expect(result.explanationBullets.some((b) => b.includes('Found: 24 product cards'))).toBe(true);
    expect(result.explanationBullets.some((b) => b.includes('Pagination detected:'))).toBe(true);
  });

  it('inspects directory_reviews.html: Microdata, business listings, and Load More pagination', () => {
    const dom = loadFixtureDom(
      'directory_reviews.html',
      'https://dir.nexora.local/directory_reviews.html'
    );
    const doc = dom.window.document;

    const result = inspectPage(doc);
    expect(result.category).toBe('directory');
    expect(result.layoutType).toBe('business-listing');
    expect(result.detectedPagination?.mode).toBe('load-more');
    expect(result.repeatingGroups[0]?.itemCount).toBe(10);

    const microdata = extractMicrodataBlocks(doc);
    expect(microdata.length).toBeGreaterThanOrEqual(1);
    const totalMicrodataItems = microdata.reduce((s, b) => s + b.itemCount, 0);
    expect(totalMicrodataItems).toBe(10);

    const entities = extractUnstructuredEntities(doc);
    expect(entities.phones.length).toBeGreaterThan(0);
    expect(entities.ratings.length).toBeGreaterThan(0);
  });

  it('safely handles malformed JSON-LD, parses RDFa, and enforces privacy & access gate checks', () => {
    const dom = new JSDOM(`
      <!DOCTYPE html>
      <html>
        <head>
          <meta property="og:title" content="Secure Portal">
          <script type="application/ld+json">{ invalid json !!!</script>
          <script type="application/ld+json">{"@context":"https://schema.org","@type":"Article","headline":"Real Title"}</script>
        </head>
        <body>
          <h1>Real Title</h1>
          <div vocab="https://schema.org/" typeof="Person">
            <span property="name">Ada Lovelace</span>
            <span property="jobTitle">Mathematician</span>
          </div>
          <form>
            <input type="text" name="user" value="alice">
            <input type="password" name="secret" value="top-secret-password">
          </form>
          <div class="g-recaptcha"></div>
        </body>
      </html>
    `);
    const doc = dom.window.document;
    const warnings: string[] = [];
    const ld = extractJsonLdBlocks(doc, warnings);
    expect(ld.length).toBe(1);
    expect(warnings.some((w) => w.includes('malformed JSON-LD'))).toBe(true);

    const rdfa = extractRdfaBlocks(doc);
    expect(rdfa.length).toBe(1);
    expect(rdfa[0]?.schemaType).toBe('RDFa:Person');

    const og = extractOpenGraphAndMetaBlocks(doc);
    expect(og.length).toBe(1);

    const allSd = extractStructuredData(doc);
    const validation = validateStructuredDataAgainstDom(allSd, doc);
    expect(validation.find((v) => v.format === 'json-ld')?.isConsistentWithDom).toBe(true);
    expect(validation.find((v) => v.schemaType === 'RDFa:Person')?.isConsistentWithDom).toBe(true);
    // Open Graph title "Secure Portal" is not rendered in visible DOM body, so validator flags it honestly
    expect(validation.find((v) => v.format === 'open-graph')?.isConsistentWithDom).toBe(false);

    const gates = detectAccessGates(doc);
    expect(gates.hasPasswordField).toBe(true);
    expect(gates.hasCaptcha).toBe(true);
    expect(gates.hasLoginWall).toBe(true);

    const inspection = inspectPage(doc);
    expect(inspection.isPartialInspection).toBe(true);

    // Ensure extractor skips password inputs completely
    const config: ExtractionConfig = {
      id: 'cfg_sec',
      name: 'Security Check',
      containerSelector: 'form',
      rowSelector: 'form',
      fields: [
        {
          id: 'f1',
          name: 'Secret',
          key: 'secret',
          selector: 'input[name="secret"]',
          attribute: 'value',
          dataType: 'text',
          sampleValues: [],
          confidence: 1,
          nullable: true,
          enabled: true
        }
      ],
      pagination: { mode: 'none', maxPages: 1, delayMs: 0, stopOnDuplicateBatch: true },
      deduplicateRows: false,
      waitAfterActionMs: 0,
      timeoutMs: 1000,
      cleaningRules: []
    };
    const extracted = extractRecordsFromDocument(doc, config);
    expect(extracted.records.length).toBe(0);
  });
});

describe('Pagination Signals, Expandables & Edge Cases (infinite_scroll.html & edge_cases.html)', () => {
  it('detects inner scrollable container, numbered pagination, and expandable accordions', () => {
    const dom = loadFixtureDom(
      'infinite_scroll.html',
      'https://jobs.nexora.local/infinite_scroll.html?mode=numbered'
    );
    const doc = dom.window.document;

    const result = inspectPage(doc);
    expect(result.category).toBe('job-portal');
    expect(result.expandableSections.length).toBeGreaterThan(0);

    const signals = detectPaginationSignals(doc);
    expect(signals.mode).toBe('numbered-links');
  });

  it('handles dirty data, partial cards, and SPA skeleton diagnostics in edge_cases.html', () => {
    const dom = loadFixtureDom('edge_cases.html');
    const doc = dom.window.document;

    const inspection = inspectPage(doc);
    // Before 300ms timer fires, loading skeleton should mark partial/dynamic inspection honestly
    expect(inspection.hasDynamicContent).toBe(true);
    expect(inspection.isPartialInspection).toBe(true);

    const dirtyTable = inspection.analyzedTables.find((t) =>
      t.selector.includes('#dirty-records-table')
    );
    expect(dirtyTable).toBeDefined();
    expect(dirtyTable?.duplicateRowCount).toBeGreaterThanOrEqual(1);
  });
});

describe('Universal Extractor & Chunked Execution', () => {
  it('extracts lazy-loaded product cards, colspan/rowspan tables, structured data, and 1,200-row chunked tables', async () => {
    const ecomDom = loadFixtureDom('ecommerce_catalog.html');
    const ecomDoc = ecomDom.window.document;
    const ecomInspection = inspectPage(ecomDoc);
    const cardTable = ecomInspection.tables.find((t) => t.sourceKind === 'card-list')!;
    expect(cardTable).toBeDefined();

    const ecomConfig: ExtractionConfig = {
      id: 'cfg_ecom',
      name: 'Products',
      containerSelector: cardTable.selector,
      rowSelector: cardTable.rowSelector,
      fields: cardTable.fields,
      pagination: { mode: 'none', maxPages: 1, delayMs: 0, stopOnDuplicateBatch: true },
      deduplicateRows: false,
      waitAfterActionMs: 0,
      timeoutMs: 5000,
      cleaningRules: []
    };
    const ecomExtracted = extractRecordsFromDocument(ecomDoc, ecomConfig);
    expect(ecomExtracted.records.length).toBe(24);
    // Lazy-loaded image (index >= 6) must resolve data-src instead of placeholder!
    const lazyCardImg = String(ecomExtracted.records[10]?.values['image'] ?? '');
    expect(lazyCardImg).toContain('data:image/svg+xml');
    expect(lazyCardImg).not.toContain('Loading...');

    // Structured data & unstructured entity record conversion
    const sdRecords = extractRecordsFromStructuredData(
      ecomInspection.structuredData,
      'https://shop.nexora.local/ecommerce_catalog.html'
    );
    expect(sdRecords.length).toBeGreaterThanOrEqual(24);

    const entityRecords = extractUnstructuredRecords(ecomDoc);
    expect(entityRecords.length).toBeGreaterThan(10);

    // Colspan/rowspan & 1,200-row chunked extraction
    const tblDom = loadFixtureDom('tables_multi.html');
    const tblDoc = tblDom.window.document;
    const allTables = findTables(tblDoc);

    const colspanTable = allTables.find((t) =>
      t.selector.includes('#colspan-rowspan-table')
    )!;
    const colspanExtracted = extractRecordsFromDocument(tblDoc, {
      id: 'cfg_colspan',
      name: 'Colspan',
      containerSelector: colspanTable.selector,
      rowSelector: colspanTable.rowSelector,
      fields: colspanTable.fields,
      pagination: { mode: 'none', maxPages: 1, delayMs: 0, stopOnDuplicateBatch: true },
      deduplicateRows: false,
      waitAfterActionMs: 0,
      timeoutMs: 5000,
      cleaningRules: []
    });
    expect(colspanExtracted.records.length).toBe(4);
    expect(colspanExtracted.records[1]?.values['region']).toBe('North America');
    expect(colspanExtracted.records[3]?.values['region']).toBe('Europe');

    const largeTable = allTables.find((t) =>
      t.selector.includes('#large-1200-table')
    )!;
    let batchCount = 0;
    const progressEvents: number[] = [];
    const controller = startChunkedExtraction(
      tblDoc,
      {
        id: 'cfg_1200',
        name: '1200 Rows',
        containerSelector: largeTable.selector,
        rowSelector: largeTable.rowSelector,
        fields: largeTable.fields,
        pagination: { mode: 'none', maxPages: 1, delayMs: 0, stopOnDuplicateBatch: true },
        deduplicateRows: false,
        waitAfterActionMs: 0,
        timeoutMs: 10000,
        cleaningRules: []
      },
      { sessionId: 'sess_1200', chunkSize: 200 },
      {
        onBatch: () => {
          batchCount += 1;
        },
        onProgress: (p) => {
          progressEvents.push(p.uniqueRecords);
        }
      }
    );

    const records1200 = await controller.promise;
    expect(records1200.length).toBe(1200);
    expect(batchCount).toBe(6);
    expect(progressEvents[progressEvents.length - 1]).toBe(1200);
  });
});

describe('Visual Overlays, Interactive Picker & Content Script Orchestrator', () => {
  it('renders Shadow DOM table overlays with numbered badges and clears cleanly', () => {
    const dom = loadFixtureDom('tables_multi.html');
    const doc = dom.window.document;
    const tables = findTables(doc);

    let clickedId = '';
    const count = showTableOverlays(tables, doc, {
      onSelectTable: (tbl) => {
        clickedId = tbl.id;
      }
    });
    expect(count).toBe(11);

    const host = getOverlayHostElement(doc);
    expect(host).not.toBeNull();
    const badges = host?.shadowRoot?.querySelectorAll('.nx-table-badge');
    expect(badges?.length).toBe(11);
    expect(badges?.[0]?.textContent).toMatch(/^TABLE 01 · \d+×\d+ · High$/);

    // Click TABLE 01 badge
    (badges?.[0] as HTMLButtonElement).click();
    expect(clickedId).toBe(tables[0]!.id);

    const highlighted = highlightElementsBySelector('#standard-accounts-table', {}, doc);
    expect(highlighted).toBe(1);

    clearOverlays(doc);
    expect(getOverlayHostElement(doc)).toBeNull();
  });

  it('generalizes repeating sibling selectors and handles interactive picker HUD', () => {
    const dom = loadFixtureDom('ecommerce_catalog.html');
    const doc = dom.window.document;

    const firstCard = doc.querySelector('.product-card')!;
    const firstPrice = firstCard.querySelector('.price-current')!;

    expect(classifyElementBadge(firstCard)).toBe('Product Card');
    expect(classifyElementBadge(firstPrice)).toBe('Price');

    const singleResult = buildPickerSelectionResult(firstCard, 'container', 'single');
    expect(singleResult.matchedCount).toBe(1);

    const repeatingResult = buildPickerSelectionResult(firstCard, 'row', 'repeating');
    expect(repeatingResult.matchedCount).toBe(24);
    expect(repeatingResult.explanation).toContain('24 repeating Product Card');

    const fieldRepeatingResult = buildPickerSelectionResult(firstPrice, 'field', 'repeating');
    expect(fieldRepeatingResult.matchedCount).toBe(24);

    // Interactive startElementPicker + HUD Exit Selection button
    let pickedCount = 0;
    let cancelled = false;
    startElementPicker(
      doc,
      { mode: 'row', initialGranularity: 'repeating' },
      {
        onSelect: (res) => {
          pickedCount = res.matchedCount;
        },
        onCancel: () => {
          cancelled = true;
        }
      }
    );

    const host = getOverlayHostElement(doc)!;
    expect(host.shadowRoot?.querySelector('.nx-hud')).not.toBeNull();

    // Simulate clicking product card
    firstCard.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    expect(pickedCount).toBe(24);

    // Simulate clicking Exit Selection button inside HUD
    const exitBtn = host.shadowRoot?.querySelector('.nx-exit-btn') as HTMLButtonElement;
    exitBtn.click();
    expect(cancelled).toBe(true);
    expect(getOverlayHostElement(doc)).toBeNull();

    stopElementPicker(doc);
  });

  it('dispatches all NEXORA_* content messages cleanly', () => {
    const dom = loadFixtureDom('tables_multi.html');
    const doc = dom.window.document;

    const ping = handleNexoraContentMessage({ type: 'NEXORA_PING' }, doc);
    expect(ping.ok).toBe(true);

    const inspect = handleNexoraContentMessage(
      { type: 'NEXORA_INSPECT_PAGE', payload: { maxPreviewRows: 3 } },
      doc
    );
    expect(inspect.ok).toBe(true);

    const findTablesOverlay = handleNexoraContentMessage(
      { type: 'NEXORA_HIGHLIGHT_ELEMENT', payload: { selector: '__NEXORA_FIND_TABLES__' } },
      doc
    );
    expect(findTablesOverlay.ok).toBe(true);
    expect((findTablesOverlay.data as { tablesFound: number }).tablesFound).toBe(11);

    const clear = handleNexoraContentMessage({ type: 'NEXORA_CLEAR_HIGHLIGHTS' }, doc);
    expect(clear.ok).toBe(true);
    expect(getOverlayHostElement(doc)).toBeNull();

    const startPicker = handleNexoraContentMessage(
      { type: 'NEXORA_START_PICKER', payload: { mode: 'row' } },
      doc
    );
    expect(startPicker.ok).toBe(true);

    const stopPicker = handleNexoraContentMessage({ type: 'NEXORA_STOP_PICKER' }, doc);
    expect(stopPicker.ok).toBe(true);
  });

  it('coordinates multi-batch Load More extraction through NEXORA_START_EXTRACTION', async () => {
    const dom = loadFixtureDom(
      'directory_reviews.html',
      'https://dir.nexora.local/directory_reviews.html'
    );
    const doc = dom.window.document;
    const inspection = inspectPage(doc);
    const listingTable = inspection.tables.find((t) => t.sourceKind === 'card-list')!;
    expect(listingTable).toBeDefined();

    const emitted: Array<{ type: string; payload?: unknown }> = [];
    const prevChrome = (globalThis as Record<string, unknown>).chrome;
    (globalThis as Record<string, unknown>).chrome = {
      runtime: {
        sendMessage: (msg: { type: string; payload?: unknown }) => {
          emitted.push(msg);
          return Promise.resolve();
        }
      }
    };

    try {
      const startRes = handleNexoraContentMessage(
        {
          type: 'NEXORA_START_EXTRACTION',
          payload: {
            sessionId: 'sess_loadmore_test',
            config: {
              id: 'cfg_lm',
              name: 'LoadMore Directory',
              containerSelector: listingTable.selector,
              rowSelector: listingTable.rowSelector,
              fields: listingTable.fields,
              pagination: {
                mode: 'load-more',
                selector: '#load-more-btn',
                maxPages: 3,
                delayMs: 30,
                stopOnDuplicateBatch: true
              },
              deduplicateRows: true,
              waitAfterActionMs: 30,
              timeoutMs: 5000,
              cleaningRules: []
            }
          }
        },
        doc
      );
      expect(startRes.ok).toBe(true);

      // Wait briefly for the 3 Load More batches (10 + 8 + 8 = 26 records) to complete
      const deadline = Date.now() + 4000;
      while (
        !emitted.some((m) => m.type === 'NEXORA_EXTRACTION_COMPLETE') &&
        Date.now() < deadline
      ) {
        await new Promise((r) => setTimeout(r, 40));
      }

      const completeMsg = emitted.find((m) => m.type === 'NEXORA_EXTRACTION_COMPLETE');
      expect(completeMsg).toBeDefined();
      const payload = completeMsg!.payload as {
        records: Array<{ values: Record<string, unknown> }>;
      };
      expect(payload.records.length).toBe(26);
    } finally {
      (globalThis as Record<string, unknown>).chrome = prevChrome;
    }
  });

  it('broadcasts NEXORA_EXTRACTION_PROGRESS immediately on pause, resume, and stop', async () => {
    const dom = loadFixtureDom('tables_multi.html');
    const doc = dom.window.document;
    const tables = findTables(doc);
    const largeTable = tables.find((t) => t.selector.includes('#large-1200-table'))!;

    const emitted: Array<{ type: string; payload?: { status?: string } }> = [];
    const prevChrome = (globalThis as Record<string, unknown>).chrome;
    (globalThis as Record<string, unknown>).chrome = {
      runtime: {
        sendMessage: (msg: { type: string; payload?: { status?: string } }) => {
          emitted.push(msg);
          return Promise.resolve();
        }
      }
    };

    try {
      const startRes = handleNexoraContentMessage(
        {
          type: 'NEXORA_START_EXTRACTION',
          payload: {
            sessionId: 'sess_pause_test',
            config: {
              id: 'cfg_pause',
              name: 'Pause Test',
              containerSelector: largeTable.selector,
              rowSelector: largeTable.rowSelector,
              fields: largeTable.fields,
              pagination: { mode: 'none', maxPages: 1, delayMs: 0, stopOnDuplicateBatch: true },
              deduplicateRows: false,
              waitAfterActionMs: 0,
              timeoutMs: 5000,
              cleaningRules: []
            }
          }
        },
        doc
      );
      expect(startRes.ok).toBe(true);

      const pauseRes = handleNexoraContentMessage(
        { type: 'NEXORA_PAUSE_EXTRACTION', payload: { sessionId: 'sess_pause_test' } },
        doc
      );
      expect(pauseRes.ok).toBe(true);
      expect(
        emitted.some(
          (m) => m.type === 'NEXORA_EXTRACTION_PROGRESS' && m.payload?.status === 'paused'
        )
      ).toBe(true);

      const resumeRes = handleNexoraContentMessage(
        { type: 'NEXORA_RESUME_EXTRACTION', payload: { sessionId: 'sess_pause_test' } },
        doc
      );
      expect(resumeRes.ok).toBe(true);
      expect(
        emitted.some(
          (m) => m.type === 'NEXORA_EXTRACTION_PROGRESS' && m.payload?.status === 'running'
        )
      ).toBe(true);

      const stopRes = handleNexoraContentMessage(
        { type: 'NEXORA_STOP_EXTRACTION', payload: { sessionId: 'sess_pause_test' } },
        doc
      );
      expect(stopRes.ok).toBe(true);
      expect(
        emitted.some(
          (m) => m.type === 'NEXORA_EXTRACTION_PROGRESS' && m.payload?.status === 'cancelled'
        )
      ).toBe(true);

      await new Promise((r) => setTimeout(r, 40));
    } finally {
      (globalThis as Record<string, unknown>).chrome = prevChrome;
    }
  });

  it('draws tight multi-colored field & row boxes when selecting or extracting a table', async () => {
    const dom = loadFixtureDom('ecommerce_catalog.html');
    const doc = dom.window.document;
    const inspection = inspectPage(doc);
    const catalog = inspection.tables[0]!;
    expect(catalog).toBeDefined();

    // Give elements deterministic rects so jsdom renders visible bounds & chips
    const protoEl = dom.window.Element.prototype;
    const origGetRect = protoEl.getBoundingClientRect;
    let rectTick = 1;
    protoEl.getBoundingClientRect = function () {
      const idx = (rectTick += 1);
      const y = 20 + (idx % 20) * 18;
      return {
        top: y,
        left: 16 + (idx % 5) * 40,
        right: 136 + (idx % 5) * 40,
        bottom: y + 16,
        width: 120,
        height: 16,
        x: 16 + (idx % 5) * 40,
        y,
        toJSON: () => ({})
      } as DOMRect;
    };

    try {
      const count = highlightElementsBySelector(
        catalog.selector,
        {
          rowSelector: catalog.rowSelector,
          fields: catalog.fields,
          label: catalog.label,
          scrollIntoView: false
        },
        doc
      );

      expect(count).toBeGreaterThan(0);
      const host = getOverlayHostElement(doc);
      expect(host).not.toBeNull();
      const shadow = host!.shadowRoot!;
      const rowOutlines = shadow.querySelectorAll('.nx-sibling-outline');
      const fieldOutlines = shadow.querySelectorAll('.nx-highlight-outline');
      const pill = shadow.querySelector('.nx-selection-pill');
      const chips = shadow.querySelectorAll('.nx-field-chip');

      expect(rowOutlines.length).toBeGreaterThan(0);
      expect(fieldOutlines.length).toBeGreaterThan(rowOutlines.length);
      expect(pill?.textContent).toContain(catalog.label);
      expect(chips.length).toBeGreaterThan(1);

      // Verify multiple distinct border colors are used across field boxes
      const distinctColors = new Set(
        Array.from(fieldOutlines).map((el) => (el as HTMLElement).style.borderColor)
      );
      expect(distinctColors.size).toBeGreaterThan(1);

      // Verify NEXORA_START_EXTRACTION also highlights the actively extracted table fields
      clearOverlays(doc);
      expect(getOverlayHostElement(doc)).toBeNull();

      const res = handleNexoraContentMessage(
        {
          type: 'NEXORA_START_EXTRACTION',
          payload: {
            sessionId: 'sess_highlight_extract',
            config: {
              id: 'cfg_hl',
              name: 'Catalog Extract',
              containerSelector: catalog.selector,
              rowSelector: catalog.rowSelector,
              fields: catalog.fields,
              pagination: { mode: 'none', maxPages: 1, delayMs: 0, stopOnDuplicateBatch: true },
              deduplicateRows: false,
              waitAfterActionMs: 0,
              timeoutMs: 3000,
              cleaningRules: []
            }
          }
        },
        doc
      );
      expect(res.ok).toBe(true);
      const activeHost = getOverlayHostElement(doc);
      expect(activeHost?.shadowRoot?.querySelectorAll('.nx-highlight-outline').length).toBeGreaterThan(
        0
      );
      await new Promise((r) => setTimeout(r, 40));
    } finally {
      clearOverlays(doc);
      protoEl.getBoundingClientRect = origGetRect;
    }
  });
});
