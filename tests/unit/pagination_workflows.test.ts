import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BuiltInWorkflowId, ExtractedRecord } from '@/types';
import {
  AutoScrollEngine,
  PaginationController,
  detectAccessGate,
  detectPagination,
  toExtractionProgress,
  waitForDomStabilization,
  type PaginationStatus
} from '@/engine/pagination';
import {
  BUILT_IN_TEMPLATE_MAP,
  PLATFORM_WORKFLOWS,
  WorkflowManager,
  applyNormalizerHook,
  createWorkflowManager,
  extractWithWorkflow,
  getBuiltInWorkflowById,
  getGroupedBuiltInWorkflows,
  matchBuiltInWorkflows
} from '@/workflows';

function createDom(html: string, url = 'https://example.com/list?page=1'): Document {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const baseEl = doc.createElement('base');
  baseEl.href = url;
  doc.head.prepend(baseEl);
  Object.defineProperty(doc, 'defaultView', {
    value: window,
    configurable: true
  });
  return doc;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Pagination Detector & Access Gates', () => {
  it('detects rel="next", aria-label, load-more, numbered links, and custom overrides', () => {
    const docRel = createDom(`
      <html><body>
        <a href="/list?page=2" rel="next">Next Page →</a>
      </body></html>
    `);
    const resRel = detectPagination(docRel);
    expect(resRel.strategy.mode).toBe('next-button');
    expect(resRel.nextElementSelector).toContain('rel="next"');
    expect(resRel.accessGate.blocked).toBe(false);

    const docLoadMore = createDom(`
      <html><body>
        <div class="list"><div class="item">Item 1</div></div>
        <button id="load-more-btn" type="button">Show More Results</button>
      </body></html>
    `);
    const resLoadMore = detectPagination(docLoadMore);
    expect(resLoadMore.strategy.mode).toBe('load-more');
    expect(resLoadMore.nextElementSelector).toBe('#load-more-btn');

    const docNumbered = createDom(`
      <html><body>
        <nav aria-label="Pagination">
          <a href="?page=1">1</a>
          <a href="?page=2" aria-current="page" class="active">2</a>
          <a href="?page=3" id="p3">3</a>
          <a href="?page=4">4</a>
        </nav>
      </body></html>
    `, 'https://example.com/jobs?page=2');
    const resNum = detectPagination(docNumbered);
    expect(resNum.currentPageNumber).toBe(2);
    expect(resNum.totalPagesDetected).toBe(4);
    expect(resNum.candidates.some((c) => c.mode === 'numbered-links' && c.pageNumber === 3)).toBe(true);

    const resCustom = detectPagination(docLoadMore, {
      nextSelector: '#load-more-btn'
    });
    expect(resCustom.strategy.selector).toBe('#load-more-btn');
    expect(resCustom.strategy.confidence).toBe(99);
  });

  it('ignores disabled controls and detects end-of-feed markers', () => {
    const docEnd = createDom(`
      <html><body>
        <button class="next-btn" disabled aria-disabled="true">Next</button>
        <div class="feed-status">No more results available.</div>
      </body></html>
    `);
    const res = detectPagination(docEnd);
    expect(res.strategy.mode).toBe('none');
    expect(res.isEndReached).toBe(true);
  });

  it('detects CAPTCHA and login walls cleanly without attempting bypass', () => {
    const captchaDoc = createDom(`
      <html><head><title>Security Check</title></head>
      <body>
        <div class="g-recaptcha" data-sitekey="abc"></div>
        <p>Please verify you are a human to continue.</p>
      </body></html>
    `);
    const gate1 = detectAccessGate(captchaDoc);
    expect(gate1.blocked).toBe(true);
    expect(gate1.kind).toBe('captcha');

    const loginDoc = createDom(`
      <html><body>
        <div role="dialog" class="login-wall">
          <h2>Sign in to continue viewing profiles</h2>
          <input type="password" name="pwd" />
        </div>
      </body></html>
    `, 'https://www.linkedin.com/authwall');
    const gate2 = detectAccessGate(loginDoc);
    expect(gate2.blocked).toBe(true);
    expect(gate2.kind).toBe('login-wall');
  });
});

describe('AutoScrollEngine & MutationObserver Stabilization', () => {
  it('resolves DOM stabilization via MutationObserver quiet window instead of blind maxWait', async () => {
    const doc = createDom(`<html><body><div id="feed"></div></body></html>`);
    const feed = doc.getElementById('feed')!;

    setTimeout(() => {
      const card = doc.createElement('div');
      card.textContent = 'Async item';
      feed.appendChild(card);
    }, 25);

    const outcome = await waitForDomStabilization(feed, {
      quietWindowMs: 40,
      maxWaitMs: 1500
    });

    expect(outcome.mutationsObserved).toBeGreaterThanOrEqual(1);
    expect(outcome.settledReason).toBe('quiet-window');
    expect(outcome.waitedMs).toBeLessThan(1000);
  });

  it('scrolls window feed, tracks new vs duplicate items, and stops at end-of-feed', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const doc = createDom(`
      <html><body>
        <div id="feed">
          <div class="job-card" data-id="1">Engineer 1</div>
          <div class="job-card" data-id="2">Engineer 2</div>
        </div>
        <div id="footer"></div>
      </body></html>
    `, 'https://example.com/feed');

    let batchCounter = 0;
    const onScroll = (): void => {
      if (batchCounter >= 2) return;
      batchCounter += 1;
      const feed = doc.getElementById('feed')!;
      for (let i = 1; i <= 2; i += 1) {
        const id = batchCounter * 2 + i;
        const card = doc.createElement('div');
        card.className = 'job-card';
        card.setAttribute('data-id', String(id));
        card.textContent = `Engineer ${id}`;
        feed.appendChild(card);
      }
      if (batchCounter === 2) {
        const end = doc.createElement('p');
        end.className = 'no-more-results';
        end.textContent = 'No more results';
        doc.getElementById('footer')!.appendChild(end);
      }
    };
    window.addEventListener('scroll', onScroll);

    const engine = new AutoScrollEngine();
    const batches: number[] = [];
    try {
      const result = await engine.run(doc, {
        itemSelector: '.job-card',
        maxSteps: 6,
        quietWindowMs: 30,
        maxWaitMs: 300,
        delayMs: 10,
        subStepDelayMs: 5,
        onBatch: (b) => batches.push(b.newItemsCount)
      });

      expect(result.state).toBe('completed');
      expect(result.stopReason).toBe('completed-end-of-feed');
      expect(result.totalItemsSeen).toBe(6);
      expect(batches[0]).toBe(2);
      expect(result.matchedElements).toHaveLength(6);
    } finally {
      window.removeEventListener('scroll', onScroll);
    }
  });

  it('supports inner scrollable containers, pause/resume, and stop', async () => {
    const doc = createDom(`
      <html><body>
        <div id="scroller" style="overflow-y: auto; height: 200px;">
          <div class="row" data-id="a">Row A</div>
        </div>
      </body></html>
    `, 'https://example.com/inner');
    const scroller = doc.getElementById('scroller')!;
    Object.defineProperty(scroller, 'scrollHeight', { value: 900, configurable: true });
    Object.defineProperty(scroller, 'clientHeight', { value: 200, configurable: true });

    let step = 0;
    scroller.addEventListener('scroll', () => {
      if (step >= 3) return;
      step += 1;
      const item = doc.createElement('div');
      item.className = 'row';
      item.setAttribute('data-id', `item-${step}`);
      item.textContent = `Row ${step}`;
      scroller.appendChild(item);
    });

    const engine = new AutoScrollEngine();
    const runPromise = engine.run(doc, {
      itemSelector: '.row',
      scrollContainerSelector: '#scroller',
      maxSteps: 5,
      quietWindowMs: 25,
      maxWaitMs: 250,
      delayMs: 20,
      subStepDelayMs: 5,
      onBatch: (b) => {
        if (b.stepIndex === 1) {
          engine.pause();
          setTimeout(() => engine.resume(), 30);
        }
      }
    });

    const res = await runPromise;
    expect(res.totalItemsSeen).toBeGreaterThanOrEqual(3);
    expect(res.state).toBe('completed');
  });

  it('halts on access gate during scroll while preserving already-seen items', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const doc = createDom(`
      <html><body>
        <div id="feed"><div class="item" data-id="1">Item 1</div></div>
      </body></html>
    `, 'https://example.com/feed');
    const onScroll = (): void => {
      const gate = doc.createElement('div');
      gate.className = 'cf-turnstile';
      doc.body.appendChild(gate);
    };
    window.addEventListener('scroll', onScroll);

    const engine = new AutoScrollEngine();
    try {
      const res = await engine.run(doc, {
        itemSelector: '.item',
        quietWindowMs: 25,
        maxWaitMs: 200,
        delayMs: 10,
        subStepDelayMs: 5
      });

      expect(res.state).toBe('blocked');
      expect(res.stopReason).toBe('access-gate');
      expect(res.accessGate?.kind).toBe('captcha');
      expect(res.matchedElements).toHaveLength(1);
    } finally {
      window.removeEventListener('scroll', onScroll);
    }
  });
});

describe('PaginationController', () => {
  const buildExtractor = (rowSelector: string) => (doc: Document, pageIndex: number): ExtractedRecord[] =>
    Array.from(doc.querySelectorAll(rowSelector)).map((el, idx) => ({
      id: `rec_${pageIndex}_${idx}`,
      rowIndex: idx,
      pageIndex,
      sourceUrl: doc.location?.href ?? '',
      extractedAt: Date.now(),
      values: {
        title: el.querySelector('.title')?.textContent?.trim() ?? el.textContent?.trim() ?? ''
      }
    }));

  it('handles Load More pagination, deduplicates cumulative items, and emits status', async () => {
    const doc = createDom(`
      <html><body>
        <div id="list">
          <div class="card"><span class="title">Alpha</span></div>
          <div class="card"><span class="title">Beta</span></div>
        </div>
        <button id="load-more">Load More</button>
      </body></html>
    `);

    let clicks = 0;
    const btn = doc.getElementById('load-more')!;
    btn.addEventListener('click', () => {
      clicks += 1;
      const list = doc.getElementById('list')!;
      if (clicks === 1) {
        const c = doc.createElement('div');
        c.className = 'card';
        c.innerHTML = '<span class="title">Gamma</span>';
        list.appendChild(c);
      } else {
        btn.setAttribute('disabled', 'true');
      }
    });

    const statuses: PaginationStatus[] = [];
    const controller = new PaginationController();
    const result = await controller.run(doc, {
      strategy: {
        mode: 'load-more',
        selector: '#load-more',
        maxPages: 4,
        delayMs: 10,
        stopOnDuplicateBatch: true
      },
      rowSelector: '.card',
      quietWindowMs: 25,
      maxWaitMs: 250,
      extractPageRecords: buildExtractor('.card'),
      onStatus: (s) => statuses.push({ ...s })
    });

    expect(result.status.state).toBe('completed');
    expect(result.records.map((r) => r.values.title)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(result.status.duplicateRecords).toBeGreaterThan(0);
    expect(statuses.length).toBeGreaterThan(0);

    const progress = toExtractionProgress('sess_1', result.status, 4, result.diagnostics.elapsedMs);
    expect(progress.status).toBe('completed');
    expect(progress.recordsExtracted).toBe(3);
  });

  it('navigates url-pattern & next-button pages and preserves partial records on failure', async () => {
    const page1 = createDom(
      `<html><body>
        <div class="card"><span class="title">Item P1</span></div>
        <a id="next" href="https://example.com/list?page=2">Next</a>
      </body></html>`,
      'https://example.com/list?page=1'
    );
    const page2 = createDom(
      `<html><body>
        <div class="card"><span class="title">Item P2</span></div>
        <a id="next" href="https://example.com/list?page=3">Next</a>
      </body></html>`,
      'https://example.com/list?page=2'
    );

    const controller = new PaginationController();
    const onNavigateUrl = vi.fn(async (url: string) => {
      if (url.includes('page=2')) return page2;
      return null; // Simulate failure on page 3
    });

    const result = await controller.run(page1, {
      strategy: {
        mode: 'next-button',
        selector: '#next',
        maxPages: 5,
        delayMs: 5,
        stopOnDuplicateBatch: true
      },
      rowSelector: '.card',
      extractPageRecords: buildExtractor('.card'),
      onNavigateUrl
    });

    expect(result.status.state).toBe('error');
    expect(result.diagnostics.partialPreserved).toBe(true);
    expect(result.records.map((r) => r.values.title)).toEqual(['Item P1', 'Item P2']);
    expect(result.diagnostics.recoveryHint).toContain('2 records saved');
  });

  it('supports url-pattern and numbered-links pagination modes cleanly', async () => {
    const p1 = createDom(`<html><body><div class="row">R1</div></body></html>`, 'https://example.com/p?page=1');
    const p2 = createDom(`<html><body><div class="row">R2</div></body></html>`, 'https://example.com/p?page=2');

    const controller = new PaginationController();
    const resUrl = await controller.run(p1, {
      strategy: {
        mode: 'url-pattern',
        urlPattern: 'https://example.com/p?page={page}',
        maxPages: 2,
        delayMs: 5,
        stopOnDuplicateBatch: true
      },
      rowSelector: '.row',
      extractPageRecords: buildExtractor('.row'),
      onNavigateUrl: async (_url, nextPage) => (nextPage === 2 ? p2 : null)
    });

    expect(resUrl.status.state).toBe('completed');
    expect(resUrl.records.map((r) => r.values.title)).toEqual(['R1', 'R2']);

    const numDoc = createDom(`
      <html><body>
        <div id="items"><div class="row">Page 1 Row</div></div>
        <nav aria-label="Pagination">
          <a href="#" aria-current="page" class="active">1</a>
          <a href="#" id="num-p2">2</a>
        </nav>
      </body></html>
    `);
    numDoc.getElementById('num-p2')!.addEventListener('click', (e) => {
      e.preventDefault();
      numDoc.querySelector('[aria-current="page"]')?.removeAttribute('aria-current');
      numDoc.getElementById('num-p2')!.setAttribute('aria-current', 'page');
      const r = numDoc.createElement('div');
      r.className = 'row';
      r.textContent = 'Page 2 Row';
      numDoc.getElementById('items')!.appendChild(r);
    });

    const resNum = await controller.run(numDoc, {
      strategy: {
        mode: 'numbered-links',
        maxPages: 3,
        delayMs: 5,
        stopOnDuplicateBatch: true
      },
      rowSelector: '.row',
      quietWindowMs: 25,
      maxWaitMs: 250,
      extractPageRecords: buildExtractor('.row')
    });

    expect(resNum.status.state).toBe('completed');
    expect(resNum.records.map((r) => r.values.title)).toEqual(['Page 1 Row', 'Page 2 Row']);
  });

  it('falls back to auto-detected next control when strategy.selector fails on page 2 and scrolls tall batches without early repeat-ceiling', async () => {
    const p1 = createDom(`
      <html><body>
        <div class="row">P1</div>
        <nav id="pagination-nav">
          <span class="prev disabled">Prev</span>
          <a href="?page=2" rel="next" class="next-page">Next</a>
        </nav>
      </body></html>
    `, 'https://example.com/cat?page=1');
    const p2 = createDom(`
      <html><body>
        <div class="row">P2</div>
        <nav id="pagination-nav">
          <a href="?page=1" class="prev">Prev</a>
          <a href="?page=3" rel="next" class="next-page">Next</a>
        </nav>
      </body></html>
    `, 'https://example.com/cat?page=2');
    const p3 = createDom(`
      <html><body>
        <div class="row">P3</div>
        <nav id="pagination-nav">
          <a href="?page=2" class="prev">Prev</a>
        </nav>
      </body></html>
    `, 'https://example.com/cat?page=3');

    const controller = new PaginationController();
    const res = await controller.run(p1, {
      strategy: {
        mode: 'next-button',
        // Fragile positional selector that matches only page 1, not page 2
        selector: '#pagination-nav > a:nth-of-type(1).next-page',
        maxPages: 5,
        delayMs: 5,
        stopOnDuplicateBatch: true
      },
      rowSelector: '.row',
      extractPageRecords: buildExtractor('.row'),
      onNavigateUrl: async (_url, nextPage) => (nextPage === 2 ? p2 : nextPage === 3 ? p3 : null)
    });
    expect(res.records.map((r) => r.values.title)).toEqual(['P1', 'P2', 'P3']);

    // Tall batch auto-scroll (each batch adds 1600px height while scrollStepPx is 480)
    const doc = createDom(`
      <html><body>
        <div id="scroller" style="overflow-y: auto; height: 400px;">
          <div class="card" data-id="1">C1</div>
        </div>
      </body></html>
    `, 'https://example.com/tall-feed');
    const scroller = doc.getElementById('scroller')!;
    let currentHeight = 1800;
    Object.defineProperty(scroller, 'scrollHeight', { get: () => currentHeight, configurable: true });
    Object.defineProperty(scroller, 'clientHeight', { value: 400, configurable: true });

    let batchesLoaded = 0;
    scroller.addEventListener('scroll', () => {
      if (scroller.scrollTop + 400 >= currentHeight - 100 && batchesLoaded < 3) {
        batchesLoaded += 1;
        currentHeight += 1600;
        const card = doc.createElement('div');
        card.className = 'card';
        card.setAttribute('data-id', `b${batchesLoaded}`);
        card.textContent = `Batch ${batchesLoaded}`;
        scroller.appendChild(card);
      }
    });

    const scrollEngine = new AutoScrollEngine();
    const tallRes = await scrollEngine.run(doc, {
      itemSelector: '.card',
      scrollContainerSelector: '#scroller',
      scrollStepPx: 480,
      maxSteps: 20,
      quietWindowMs: 15,
      maxWaitMs: 150,
      delayMs: 5,
      subStepDelayMs: 2,
      repeatCeiling: 2
    });
    expect(tallRes.totalItemsSeen).toBe(4);
    expect(batchesLoaded).toBe(3);
  });
});

describe('Top 20 Website Workflow Library & Layered Extraction', () => {
  it('contains all 20 built-in platforms at version 1.0.0 across 5 groups and maps all BuiltInWorkflowIds', () => {
    expect(PLATFORM_WORKFLOWS).toHaveLength(20);
    const ids = PLATFORM_WORKFLOWS.map((w) => w.id);
    const expectedIds = [
      'amazon', 'ebay', 'walmart', 'etsy', 'aliexpress', 'bestbuy', 'target',
      'yelp', 'google_maps', 'tripadvisor', 'booking', 'airbnb',
      'zillow', 'realtor',
      'indeed', 'linkedin', 'glassdoor',
      'producthunt', 'crunchbase', 'youtube'
    ];
    expect(ids).toEqual(expect.arrayContaining(expectedIds));

    for (const wf of PLATFORM_WORKFLOWS) {
      expect(wf.version).toBe('1.0.0');
      expect(wf.isBuiltIn).toBe(true);
      expect(wf.layeredFields.length).toBeGreaterThanOrEqual(5);
      expect(wf.deduplicateKeys.length).toBeGreaterThanOrEqual(1);
      expect(wf.compatibility.rateLimitGuidance.length).toBeGreaterThan(0);
    }

    const grouped = getGroupedBuiltInWorkflows();
    expect(grouped['E-Commerce']).toHaveLength(7);
    expect(grouped['Local & Travel']).toHaveLength(5);
    expect(grouped['Real Estate']).toHaveLength(2);
    expect(grouped['Jobs & Professional']).toHaveLength(3);
    expect(grouped['Tech & Media']).toHaveLength(3);

    const templateIds = Object.keys(BUILT_IN_TEMPLATE_MAP) as BuiltInWorkflowId[];
    expect(templateIds).toHaveLength(20);
    for (const tid of templateIds) {
      expect(getBuiltInWorkflowById(tid)).toBeDefined();
    }
  });

  it('matches domain and page type accurately for platforms', () => {
    const amazonMatches = matchBuiltInWorkflows('https://www.amazon.com/s?k=laptop');
    expect(amazonMatches[0]?.workflow.id).toBe('amazon');
    expect(amazonMatches[0]?.match.pageType).toBe('search-result');

    const zillowDetail = matchBuiltInWorkflows('https://www.zillow.com/homedetails/123-main-st/999_zpid/');
    expect(zillowDetail[0]?.workflow.id).toBe('zillow');
    expect(zillowDetail[0]?.match.pageType).toBe('detail');

    const mapsSearch = matchBuiltInWorkflows('https://www.google.com/maps/search/coffee+seattle/');
    expect(mapsSearch[0]?.workflow.id).toBe('google_maps');
  });

  it('extracts via layered selectors + JSON-LD + normalizers and deduplicates records', () => {
    const doc = createDom(`
      <html>
        <head>
          <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@type": "ItemList",
            "itemListElement": [
              {
                "@type": "ListItem",
                "position": 1,
                "item": {
                  "@type": "Product",
                  "name": "Wireless Mechanical Keyboard",
                  "offers": { "price": "129.99" },
                  "aggregateRating": { "ratingValue": "4.8", "reviewCount": "540" }
                }
              }
            ]
          }
          </script>
        </head>
        <body>
          <div class="s-main-slot">
            <div data-component-type="s-search-result" data-asin="B001">
              <h2><a class="a-link-normal" href="/dp/B001"><span>  Wireless   Mechanical Keyboard </span></a></h2>
              <span class="a-price"><span class="a-offscreen">$129.99</span></span>
              <span aria-label="4.8 out of 5 stars">4.8 out of 5 stars</span>
              <a href="/dp/B001#customerReviews"><span>(540 reviews)</span></a>
              <img class="s-image" src="/images/kb.png" />
            </div>
            <div data-component-type="s-search-result" data-asin="B001">
              <h2><a class="a-link-normal" href="/dp/B001"><span>Wireless Mechanical Keyboard</span></a></h2>
              <span class="a-price"><span class="a-offscreen">$129.99</span></span>
            </div>
          </div>
        </body>
      </html>
    `, 'https://www.amazon.com/s?k=keyboard');

    const amazon = getBuiltInWorkflowById('amazon')!;
    const result = extractWithWorkflow(amazon, doc);

    expect(result.rawRowCount).toBe(2);
    expect(result.deduplicatedCount).toBe(1);
    expect(result.records).toHaveLength(1);
    expect(result.usedUniversalFallback).toBe(false);
    expect(result.records[0]?.values.title).toBe('Wireless Mechanical Keyboard');
    expect(result.records[0]?.values.price).toBe(129.99);
    expect(result.records[0]?.values.rating).toBe(4.8);
    expect(result.records[0]?.values.review_count).toBe(540);
    expect(result.records[0]?.values.product_url).toBe('https://www.amazon.com/dp/B001');
    expect(result.validation.valid).toBe(true);
  });

  it('triggers universal extraction fallback automatically when platform selectors miss', () => {
    const doc = createDom(`
      <html><body>
        <main>
          <article class="generic-card">
            <h3>Ergonomic Desk Chair</h3>
            <p>$249.50 · 4.6 out of 5 stars (88 reviews)</p>
            <a href="/product/chair-1">View Product</a>
          </article>
          <article class="generic-card">
            <h3>Standing Desk Mat</h3>
            <p>$39.00 · 4.4 out of 5 stars (19 reviews)</p>
            <a href="/product/mat-2">View Product</a>
          </article>
        </main>
      </body></html>
    `, 'https://www.bestbuy.com/site/searchpage.jsp');

    const bestbuy = getBuiltInWorkflowById('bestbuy')!;
    const result = extractWithWorkflow(bestbuy, doc);

    expect(result.usedUniversalFallback).toBe(true);
    expect(result.records).toHaveLength(2);
    expect(result.records[0]?.values.title).toBe('Ergonomic Desk Chair');
    expect(result.records[0]?.values.price).toBe(249.5);
    expect(result.records[0]?.values.rating).toBe(4.6);
    expect(result.records[0]?.values.review_count).toBe(88);
  });

  it('normalizes numbers, ratings, dates, and URLs cleanly', () => {
    expect(applyNormalizerHook('  $1,299.99  ', 'currency')).toBe(1299.99);
    expect(applyNormalizerHook('1.4M views', 'number')).toBe(1400000);
    expect(applyNormalizerHook('4.7 out of 5 stars', 'rating')).toBe(4.7);
    expect(applyNormalizerHook('Jan 15, 2025', 'date')).toBe('2025-01-15');
    expect(applyNormalizerHook('/item/42', 'url', 'https://example.com/list')).toBe(
      'https://example.com/item/42'
    );
  });
});

describe('WorkflowManager CRUD & JSON Import/Export', () => {
  it('supports listing, matching, duplicating, editing, deleting, and JSON export/import', async () => {
    const manager: WorkflowManager = createWorkflowManager();

    const allBuiltIn = manager.listBuiltIn();
    expect(allBuiltIn).toHaveLength(20);

    // Duplicate built-in into editable custom workflow
    const cloned = await manager.duplicateWorkflow('amazon', 'My Custom Amazon');
    expect(cloned.isBuiltIn).toBe(false);
    expect(cloned.name).toBe('My Custom Amazon');

    // Built-in cannot be edited or deleted directly
    await expect(manager.editCustomWorkflow('amazon', { name: 'Hacked' })).rejects.toThrow();
    await expect(manager.deleteCustomWorkflow('amazon')).rejects.toThrow();

    // Edit custom workflow
    const edited = await manager.editCustomWorkflow(cloned.id, {
      description: 'Custom electronics tracking',
      urlPatterns: ['https://shop.internal/*']
    });
    expect(edited.description).toBe('Custom electronics tracking');

    // Match custom workflow by URL
    const matched = await manager.matchForUrlAndDom('https://shop.internal/catalog');
    expect(matched.some((m) => m.workflow.id === edited.id)).toBe(true);

    // Export & re-import into a fresh manager
    const exportedJson = await manager.exportWorkflowsJson([edited.id]);
    const manager2 = createWorkflowManager();
    const importRes = await manager2.importWorkflowsJson(exportedJson);
    expect(importRes.errors).toHaveLength(0);
    expect(importRes.imported).toHaveLength(1);
    expect(importRes.imported[0]?.name).toBe('My Custom Amazon');

    // Invalid JSON handled cleanly
    const badImport = await manager2.importWorkflowsJson('{ invalid json');
    expect(badImport.errors.length).toBeGreaterThan(0);

    // Delete custom workflow
    const deleted = await manager.deleteCustomWorkflow(cloned.id);
    expect(deleted).toBe(true);
    expect(await manager.listCustom()).toHaveLength(0);

    // Save brand new custom workflow and list by category
    const created = await manager.saveCustomWorkflow({
      name: 'Custom SaaS Directory',
      description: 'Extracts SaaS vendor cards',
      category: 'directory',
      urlPatterns: ['https://saas.example.com/*'],
      config: {
        containerSelector: 'main',
        rowSelector: '.vendor-card',
        fields: [
          {
            id: 'f1',
            name: 'Vendor',
            key: 'vendor',
            selector: 'h3',
            attribute: 'text',
            dataType: 'text',
            sampleValues: [],
            confidence: 0.9,
            nullable: false,
            enabled: true
          }
        ],
        pagination: {
          mode: 'next-button',
          selector: 'a[rel="next"]',
          maxPages: 5,
          delayMs: 500,
          stopOnDuplicateBatch: true
        },
        deduplicateRows: true,
        waitAfterActionMs: 500,
        timeoutMs: 10000,
        cleaningRules: []
      }
    });
    expect(created.id).toBe('custom_saas_directory');
    const dirList = await manager.listByCategory('directory');
    expect(dirList.some((w) => w.id === created.id)).toBe(true);
  });
});
