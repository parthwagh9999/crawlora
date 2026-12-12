import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  discoverAdditionalTableFields,
  extractTablePreviewRows
} from '@/engine/detector/field-discovery';
import { buildPickerSelectionResult } from '@/engine/element-picker';
import { inspectPage } from '@/engine/detector/page-recognizer';
import { PaginationController } from '@/engine/pagination';
import { handleNexoraContentMessage } from '@/content';

const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom') as {
  JSDOM: new (html: string, options?: { url?: string }) => {
    window: Window & { document: Document };
  };
};

function createEtsyStyleCardDom(): Document {
  const html = `
    <!DOCTYPE html>
    <html>
      <body>
        <main>
          <ul class="listings-grid">
            <li class="listing-card" data-listing-id="1001" data-shop-id="shop-oak">
              <a class="listing-link" href="https://example.com/listing/1001">
                <img src="https://example.com/img1.jpg" alt="Handmade Oak Desk Organizer" />
              </a>
              <h3 class="listing-title">Oak Desk Organizer</h3>
              <span class="price-current">$42.00</span>
              <span class="price-was"><span>$60.00</span></span>
              <span class="rating-wrap"><span class="rating-stars">4.9</span></span>
              <span class="badge-ship">Free shipping</span>
              <span class="seller-badge">Star Seller</span>
              <span class="inventory-flag">Only 3 left</span>
              <a class="shop-link" href="https://example.com/shop/oakstudio">OakStudio</a>
            </li>
            <li class="listing-card" data-listing-id="1002" data-shop-id="shop-pine">
              <a class="listing-link" href="https://example.com/listing/1002">
                <img src="https://example.com/img2.jpg" alt="Walnut Pen Tray" />
              </a>
              <h3 class="listing-title">Walnut Pen Tray</h3>
              <span class="price-current">$28.00</span>
              <span class="price-was"><span>$35.00</span></span>
              <span class="rating-wrap"><span class="rating-stars">4.8</span></span>
              <span class="badge-ship">Free shipping</span>
              <span class="seller-badge">Bestseller</span>
              <span class="inventory-flag">Only 1 left</span>
              <a class="shop-link" href="https://example.com/shop/pinecraft">PineCraft</a>
            </li>
            <li class="listing-card" data-listing-id="1003" data-shop-id="shop-ash">
              <a class="listing-link" href="https://example.com/listing/1003">
                <img src="https://example.com/img3.jpg" alt="Ash Wood Stand" />
              </a>
              <h3 class="listing-title">Ash Monitor Stand</h3>
              <span class="price-current">$65.00</span>
              <span class="price-was"><span>$80.00</span></span>
              <span class="rating-wrap"><span class="rating-stars">5.0</span></span>
              <span class="badge-ship">Free shipping</span>
              <span class="seller-badge">Star Seller</span>
              <span class="inventory-flag">In stock</span>
              <a class="shop-link" href="https://example.com/shop/ashworks">AshWorks</a>
            </li>
          </ul>
        </main>
      </body>
    </html>
  `;
  const dom = new JSDOM(html, { url: 'https://example.com/search?q=desk' });
  return dom.window.document;
}

describe('Deep Table Field Discovery & Table-Scoped Picking', () => {
  it('avoids duplicate column names like Rating/Rating or Price/Price on repeating cards', () => {
    const doc = createEtsyStyleCardDom();
    const inspection = inspectPage(doc, { maxPreviewRows: 5 });
    expect(inspection.tables.length).toBeGreaterThan(0);

    for (const tbl of inspection.tables) {
      const names = tbl.fields.map((f) => f.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it('discovers unmapped badges, shipping info, discounts, secondary shop URLs, image alts, and data-* attrs', () => {
    const doc = createEtsyStyleCardDom();
    const inspection = inspectPage(doc, { maxPreviewRows: 5 });
    const cardTable = inspection.tables[0]!;

    const discovered = discoverAdditionalTableFields(doc, {
      rowSelector: cardTable.rowSelector,
      containerSelector: cardTable.selector,
      existingFields: cardTable.fields
    });

    expect(discovered.length).toBeGreaterThanOrEqual(3);

    const discoveredNames = discovered.map((c) => c.field.name);
    expect(discoveredNames.some((n) => /shipping/i.test(n))).toBe(true);
    expect(discoveredNames.some((n) => /badge|seller/i.test(n))).toBe(true);
    expect(discoveredNames.some((n) => /availability|stock/i.test(n))).toBe(true);
    expect(discoveredNames.some((n) => /listing id/i.test(n))).toBe(true);

    const shipCandidate = discovered.find((c) => /shipping/i.test(c.field.name))!;
    expect(shipCandidate.matchCount).toBe(3);
    expect(shipCandidate.field.sampleValues).toContain('Free shipping');

    // Adding discovered fields updates live table preview rows
    const mergedFields = [
      ...cardTable.fields,
      ...discovered.slice(0, 3).map((d) => d.field)
    ];
    const previewRes = extractTablePreviewRows(doc, {
      containerSelector: cardTable.selector,
      rowSelector: cardTable.rowSelector,
      fields: mergedFields,
      maxRows: 3
    });
    expect(previewRes).toHaveLength(3);
    expect(previewRes[0]![shipCandidate.field.key]).toBe('Free shipping');
  });

  it('dispatches NEXORA_DISCOVER_TABLE_FIELDS and NEXORA_EXTRACT_TABLE_FIELDS through content script', () => {
    const doc = createEtsyStyleCardDom();
    const inspection = inspectPage(doc, { maxPreviewRows: 3 });
    const tbl = inspection.tables[0]!;

    const discResp = handleNexoraContentMessage(
      {
        type: 'NEXORA_DISCOVER_TABLE_FIELDS',
        payload: {
          tableId: tbl.id,
          containerSelector: tbl.selector,
          rowSelector: tbl.rowSelector,
          existingFields: tbl.fields
        }
      },
      doc
    );
    expect(discResp.ok).toBe(true);
    const list = discResp.data as ReturnType<typeof discoverAdditionalTableFields>;
    expect(list.length).toBeGreaterThan(0);

    const updatedFields = [...tbl.fields, list[0]!.field];
    const extResp = handleNexoraContentMessage(
      {
        type: 'NEXORA_EXTRACT_TABLE_FIELDS',
        payload: {
          containerSelector: tbl.selector,
          rowSelector: tbl.rowSelector,
          fields: updatedFields,
          maxRows: 3
        }
      },
      doc
    );
    expect(extResp.ok).toBe(true);
    const rows = extResp.data as Record<string, string>[];
    expect(rows.length).toBe(3);
    expect(Object.keys(rows[0]!)).toContain(list[0]!.field.key);
  });

  it('computes relative selector & suggested field metadata when picking inside a specific table row', () => {
    const doc = createEtsyStyleCardDom();
    const shipBadgeEl = doc.querySelector('.badge-ship')!;
    const picked = buildPickerSelectionResult(
      shipBadgeEl,
      'field',
      'repeating',
      null,
      'ul.listings-grid > li.listing-card',
      'table_1'
    );

    expect(picked.targetTableId).toBe('table_1');
    expect(picked.matchedCount).toBe(3);
    expect(picked.sampleText).toBe('Free shipping');
    expect(picked.relativeSelector).toContain('badge-ship');
    expect(picked.suggestedAttribute).toBe('text');
  });

  it('halts before advancing to page 2 when PaginationController.stopNextPage() is called', async () => {
    const doc = createEtsyStyleCardDom();
    const controller = new PaginationController();
    let pagesVisited = 0;

    const result = await controller.run(doc, {
      strategy: {
        mode: 'url-pattern',
        urlPattern: 'https://example.com/search?page={page}',
        maxPages: 5,
        delayMs: 10,
        stopOnDuplicateBatch: true
      },
      rowSelector: 'li.listing-card',
      extractPageRecords: (_d, pageIndex) => {
        pagesVisited += 1;
        controller.stopNextPage();
        return [
          {
            id: `p${pageIndex}-r1`,
            rowIndex: 0,
            pageIndex,
            sourceUrl: 'https://example.com',
            extractedAt: Date.now(),
            values: { title: 'Oak Desk Organizer' }
          }
        ];
      }
    });

    expect(pagesVisited).toBe(1);
    expect(result.records).toHaveLength(1);
    expect(result.pendingNavigationUrl).toBeUndefined();
  });
});
