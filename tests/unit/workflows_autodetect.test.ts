import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { inspectPage } from '@/engine/detector/page-recognizer';

const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom') as {
  JSDOM: new (
    html: string,
    options?: { url?: string }
  ) => { window: Window & typeof globalThis };
};

interface SiteFixtureCase {
  id: string;
  url: string;
  title: string;
  html: string;
}

const TWENTY_SITE_FIXTURES: SiteFixtureCase[] = [
  {
    id: 'amazon',
    url: 'https://www.amazon.com/s?k=laptop',
    title: 'Amazon.com : laptop',
    html: `<main><div class="s-main-slot">
      <div data-component-type="s-search-result" data-asin="B001"><h2><a href="/dp/B001"><span>ProBook 14 Laptop</span></a></h2><span class="a-price"><span class="a-offscreen">$799.00</span></span><span class="a-icon-alt">4.6 out of 5 stars</span><img src="/img1.jpg" class="s-image"/></div>
      <div data-component-type="s-search-result" data-asin="B002"><h2><a href="/dp/B002"><span>AirLite 15 Laptop</span></a></h2><span class="a-price"><span class="a-offscreen">$949.00</span></span><span class="a-icon-alt">4.8 out of 5 stars</span><img src="/img2.jpg" class="s-image"/></div>
    </div><a class="s-pagination-next" href="/s?k=laptop&page=2">Next</a></main>`
  },
  {
    id: 'ebay',
    url: 'https://www.ebay.com/sch/i.html?_nkw=camera',
    title: 'camera for sale | eBay',
    html: `<main><ul class="srp-results">
      <li class="s-item"><a class="s-item__link" href="https://www.ebay.com/itm/111"><div class="s-item__title">Mirrorless Camera X1</div></a><span class="s-item__price">$540.00</span><img src="/cam1.jpg"/></li>
      <li class="s-item"><a class="s-item__link" href="https://www.ebay.com/itm/222"><div class="s-item__title">DSLR Camera Body</div></a><span class="s-item__price">$680.00</span><img src="/cam2.jpg"/></li>
    </ul><a class="pagination__next" href="/sch/i.html?_pgn=2">Next</a></main>`
  },
  {
    id: 'walmart',
    url: 'https://www.walmart.com/search?q=coffee+maker',
    title: 'coffee maker - Walmart.com',
    html: `<main><div data-testid="list-view">
      <div data-item-id="w1"><a href="/ip/w1"><span data-automation-id="product-title">Drip Coffee Maker</span></a><div data-automation-id="product-price">$49.98</div><span>4.4 out of 5 stars</span><img src="/w1.jpg"/></div>
      <div data-item-id="w2"><a href="/ip/w2"><span data-automation-id="product-title">Espresso Bar Brewer</span></a><div data-automation-id="product-price">$129.00</div><span>4.7 out of 5 stars</span><img src="/w2.jpg"/></div>
    </div></main>`
  },
  {
    id: 'etsy',
    url: 'https://www.etsy.com/search?q=ceramic+mug',
    title: 'Ceramic mug - Etsy',
    html: `<main><ul>
      <li class="wt-list-unstyled"><div class="v2-listing-card" data-listing-id="e1"><a class="listing-link" href="/listing/101/mug1"><h3 class="v2-listing-card__title">Handmade Ceramic Mug</h3></a><span class="currency-value">$28.00</span><img src="/e1.jpg"/></div></li>
      <li class="wt-list-unstyled"><div class="v2-listing-card" data-listing-id="e2"><a class="listing-link" href="/listing/102/mug2"><h3 class="v2-listing-card__title">Speckled Stoneware Cup</h3></a><span class="currency-value">$34.00</span><img src="/e2.jpg"/></div></li>
    </ul></main>`
  },
  {
    id: 'aliexpress',
    url: 'https://www.aliexpress.com/wholesale?SearchText=usb+hub',
    title: 'usb hub - AliExpress',
    html: `<main><div id="card-list">
      <div><a class="search-card-item" href="//www.aliexpress.com/item/1.html"><h3>USB-C 7-in-1 Hub</h3><span>$14.50</span><span>4.7 stars</span><img src="/a1.jpg"/></a></div>
      <div><a class="search-card-item" href="//www.aliexpress.com/item/2.html"><h3>Aluminum Dock Station</h3><span>$22.80</span><span>4.9 stars</span><img src="/a2.jpg"/></a></div>
    </div></main>`
  },
  {
    id: 'bestbuy',
    url: 'https://www.bestbuy.com/site/searchpage.jsp?st=monitor',
    title: 'monitor - Best Buy',
    html: `<main><ul>
      <li class="sku-item" data-sku-id="bb1"><h4 class="sku-title"><a href="/site/m1.p">27-inch 4K IPS Monitor</a></h4><div class="priceView-customer-price"><span>$299.99</span></div><img src="/bb1.jpg"/></li>
      <li class="sku-item" data-sku-id="bb2"><h4 class="sku-title"><a href="/site/m2.p">32-inch Curved Gaming Monitor</a></h4><div class="priceView-customer-price"><span>$449.99</span></div><img src="/bb2.jpg"/></li>
    </ul></main>`
  },
  {
    id: 'target',
    url: 'https://www.target.com/s?searchTerm=blender',
    title: 'Blender : Target',
    html: `<main>
      <div data-test="@web/ProductCard/ProductCardVariantDefault"><a data-test="product-title" href="/p/b1">Countertop Blender 900W</a><span data-test="current-price">$79.99</span><span>4.6 out of 5 stars</span><img src="/t1.jpg"/></div>
      <div data-test="@web/ProductCard/ProductCardVariantDefault"><a data-test="product-title" href="/p/b2">Personal Smoothie Blender</a><span data-test="current-price">$39.99</span><span>4.5 out of 5 stars</span><img src="/t2.jpg"/></div>
    </main>`
  },
  {
    id: 'yelp',
    url: 'https://www.yelp.com/search?find_desc=coffee&find_loc=Seattle',
    title: 'The Best Coffee in Seattle - Yelp',
    html: `<main>
      <div data-testid="serp-ia-card"><h3><a href="/biz/roastery-1">Cascade Coffee Roasters</a></h3><span>4.7 out of 5</span><span>(340 reviews)</span><address>102 Pike St, Seattle, WA</address><a href="tel:2065550111">(206) 555-0111</a></div>
      <div data-testid="serp-ia-card"><h3><a href="/biz/roastery-2">Harbor Espresso Lab</a></h3><span>4.5 out of 5</span><span>(210 reviews)</span><address>415 Pine St, Seattle, WA</address><a href="tel:2065550222">(206) 555-0222</a></div>
    </main>`
  },
  {
    id: 'google_maps',
    url: 'https://www.google.com/maps/search/bakery',
    title: 'bakery - Google Maps',
    html: `<main><div role="feed">
      <div><a class="hfpxzc" href="/maps/place/Artisan+Bakery" aria-label="Artisan Bakery"><span class="qBF1Pd">Artisan Bakery</span></a><span>4.8 stars</span><span>(420 reviews)</span><address>88 Main St</address><a href="tel:4155551010">415-555-1010</a></div>
      <div><a class="hfpxzc" href="/maps/place/Sourdough+House" aria-label="Sourdough House"><span class="qBF1Pd">Sourdough House</span></a><span>4.6 stars</span><span>(195 reviews)</span><address>19 Oak Ave</address><a href="tel:4155552020">415-555-2020</a></div>
    </div></main>`
  },
  {
    id: 'tripadvisor',
    url: 'https://www.tripadvisor.com/Restaurants-g60763-New_York.html',
    title: 'THE 10 BEST Restaurants in New York - Tripadvisor',
    html: `<main><div data-test-target="restaurants-list">
      <div><a href="/Restaurant_Review-d1"><h3>Trattoria Metro</h3></a><span>4.5 of 5</span><span>(1,280 reviews)</span><address>210 West 4th St</address></div>
      <div><a href="/Restaurant_Review-d2"><h3>Bistro Moderne</h3></a><span>4.7 of 5</span><span>(890 reviews)</span><address>55 Mercer St</address></div>
    </div></main>`
  },
  {
    id: 'booking',
    url: 'https://www.booking.com/searchresults.html?ss=Chicago',
    title: 'Booking.com: Hotels in Chicago',
    html: `<main>
      <div data-testid="property-card"><a data-testid="title-link" href="/hotel/us/chicago-1.html"><div data-testid="title">Riverfront Grand Hotel</div></a><span data-testid="price-and-discounted-price">$215</span><div data-testid="review-score">9.1</div><span data-testid="address">Downtown Chicago</span></div>
      <div data-testid="property-card"><a data-testid="title-link" href="/hotel/us/chicago-2.html"><div data-testid="title">Lakeview Boutique Inn</div></a><span data-testid="price-and-discounted-price">$178</span><div data-testid="review-score">8.8</div><span data-testid="address">Lincoln Park, Chicago</span></div>
    </main>`
  },
  {
    id: 'airbnb',
    url: 'https://www.airbnb.com/s/Austin--TX/homes',
    title: 'Airbnb | Austin - Vacation Rentals',
    html: `<main>
      <div itemprop="itemListElement"><a href="/rooms/1001"><div data-testid="listing-card-title">Modern Loft Near Congress</div></a><span>$165</span><span>4.92 stars</span><span>(84 reviews)</span></div>
      <div itemprop="itemListElement"><a href="/rooms/1002"><div data-testid="listing-card-title">Bungalow with Patio</div></a><span>$132</span><span>4.85 stars</span><span>(62 reviews)</span></div>
    </main>`
  },
  {
    id: 'zillow',
    url: 'https://www.zillow.com/homes/Austin,-TX_rb/',
    title: 'Austin TX Real Estate - Zillow',
    html: `<main><ul class="photo-cards">
      <li><article data-test="property-card"><a data-test="property-card-link" href="/homedetails/1"><h3>3 bds 2 ba 1,850 sqft</h3></a><span data-test="property-card-price">$525,000</span><address>1204 Barton Hills Dr, Austin, TX</address><img src="/z1.jpg"/></article></li>
      <li><article data-test="property-card"><a data-test="property-card-link" href="/homedetails/2"><h3>4 bds 3 ba 2,400 sqft</h3></a><span data-test="property-card-price">$689,000</span><address>908 South Lamar Blvd, Austin, TX</address><img src="/z2.jpg"/></article></li>
    </ul></main>`
  },
  {
    id: 'realtor',
    url: 'https://www.realtor.com/realestateandhomes-search/Denver_CO',
    title: 'Denver, CO Real Estate - realtor.com',
    html: `<main>
      <div data-testid="property-card"><a href="/realestateandhomes-detail/1"><h3>Single Family Home</h3></a><div data-testid="card-price">$599,000</div><div data-testid="card-address">412 Cherry Creek Rd, Denver, CO</div><img src="/r1.jpg"/></div>
      <div data-testid="property-card"><a href="/realestateandhomes-detail/2"><h3>Townhome Listing</h3></a><div data-testid="card-price">$475,000</div><div data-testid="card-address">890 Blake St, Denver, CO</div><img src="/r2.jpg"/></div>
    </main>`
  },
  {
    id: 'indeed',
    url: 'https://www.indeed.com/jobs?q=typescript+engineer',
    title: 'Typescript Engineer Jobs | Indeed.com',
    html: `<main>
      <div class="job_seen_beacon"><h2 class="jobTitle"><a href="/viewjob?jk=abc1">Senior TypeScript Engineer</a></h2><span data-testid="company-name">Northstar Systems</span><div data-testid="text-location">Remote</div><div class="salary-snippet-container">$150,000 - $180,000 a year</div></div>
      <div class="job_seen_beacon"><h2 class="jobTitle"><a href="/viewjob?jk=abc2">Frontend Platform Engineer</a></h2><span data-testid="company-name">Atlas Cloud</span><div data-testid="text-location">Seattle, WA</div><div class="salary-snippet-container">$140,000 - $165,000 a year</div></div>
    </main>`
  },
  {
    id: 'linkedin',
    url: 'https://www.linkedin.com/jobs/search/?keywords=product+designer',
    title: 'Product Designer jobs | LinkedIn',
    html: `<main><ul class="jobs-search__results-list">
      <li><a class="base-card__full-link" href="/jobs/view/100"><h3 class="base-search-card__title">Staff Product Designer</h3></a><h4 class="base-search-card__subtitle">Linear Labs</h4><span class="job-search-card__location">San Francisco, CA</span><time datetime="2026-12-09">2 days ago</time></li>
      <li><a class="base-card__full-link" href="/jobs/view/101"><h3 class="base-search-card__title">UI Systems Designer</h3></a><h4 class="base-search-card__subtitle">Metric Studio</h4><span class="job-search-card__location">New York, NY</span><time datetime="2026-12-10">1 day ago</time></li>
    </ul></main>`
  },
  {
    id: 'glassdoor',
    url: 'https://www.glassdoor.com/Job/data-analyst-jobs-SRCH_KO0,12.htm',
    title: 'Data Analyst Jobs | Glassdoor',
    html: `<main><ul>
      <li data-test="jobListing"><a data-test="job-title" href="/job-listing/1">Data Analyst II</a><div class="EmployerProfile_employerName">DataForge Inc</div><div data-test="emp-location">Boston, MA</div><div data-test="detailSalary">$95K - $115K</div><span>4.2 stars</span></li>
      <li data-test="jobListing"><a data-test="job-title" href="/job-listing/2">BI Analytics Specialist</a><div class="EmployerProfile_employerName">Harbor Health</div><div data-test="emp-location">Chicago, IL</div><div data-test="detailSalary">$88K - $105K</div><span>4.0 stars</span></li>
    </ul></main>`
  },
  {
    id: 'producthunt',
    url: 'https://www.producthunt.com/leaderboard/daily',
    title: 'Product Hunt - Daily Leaderboard',
    html: `<main>
      <section data-test="post-item-1"><a href="/posts/gridpulse"><strong>GridPulse</strong></a><p>Instant browser spreadsheet sync</p><button>412 votes</button><a href="/topics/productivity">Productivity</a></section>
      <section data-test="post-item-2"><a href="/posts/tablecraft"><strong>TableCraft</strong></a><p>Clean structured exports in one click</p><button>289 votes</button><a href="/topics/developer-tools">Developer Tools</a></section>
    </main>`
  },
  {
    id: 'crunchbase',
    url: 'https://www.crunchbase.com/discover/organization.companies',
    title: 'Companies | Crunchbase',
    html: `<main><table><thead><tr><th>Organization</th><th>Industry</th><th>Location</th><th>Funding</th></tr></thead><tbody>
      <tr><td><a href="/organization/verge-data">Verge Data</a></td><td>Analytics Software</td><td>Austin, TX</td><td>$18M</td></tr>
      <tr><td><a href="/organization/core-grid">Core Grid</a></td><td>Cloud Infrastructure</td><td>Denver, CO</td><td>$32M</td></tr>
    </tbody></table></main>`
  },
  {
    id: 'youtube',
    url: 'https://www.youtube.com/results?search_query=web+data+tools',
    title: 'web data tools - YouTube',
    html: `<main>
      <ytd-video-renderer><a id="video-title" href="/watch?v=vid1">Browser Automation Architecture Deep Dive</a><ytd-channel-name><a href="/@tech">Engineering Channel</a></ytd-channel-name><span class="inline-metadata-item">48K views</span><span class="inline-metadata-item">3 weeks ago</span><img src="/yt1.jpg"/></ytd-video-renderer>
      <ytd-video-renderer><a id="video-title" href="/watch?v=vid2">Structuring Tabular Exports Cleanly</a><ytd-channel-name><a href="/@dev">Data Craft</a></ytd-channel-name><span class="inline-metadata-item">19K views</span><span class="inline-metadata-item">5 days ago</span><img src="/yt2.jpg"/></ytd-video-renderer>
    </main>`
  }
];

describe('Auto Detect across all 20 Website Workflow Platforms', () => {
  it.each(TWENTY_SITE_FIXTURES)(
    'recognizes and auto-extracts $id ($url)',
    ({ id, url, title, html }) => {
      const dom = new JSDOM(`<!doctype html><html><head><title>${title}</title></head><body>${html}</body></html>`, {
        url
      });
      const result = inspectPage(dom.window.document, { url, maxPreviewRows: 20 });

      expect(result.recommendedTableId).toBe(`workflow_${id}`);
      expect(result.tables.length).toBeGreaterThanOrEqual(1);

      const primary = result.tables[0]!;
      expect(primary.id).toBe(`workflow_${id}`);
      expect(primary.rowCount).toBeGreaterThanOrEqual(2);
      expect(primary.previewRows.length).toBeGreaterThanOrEqual(2);
      expect(primary.fields.length).toBeGreaterThanOrEqual(3);

      const populatedCells = primary.previewRows.reduce(
        (acc, row) => acc + Object.values(row).filter((v) => String(v).trim().length > 0).length,
        0
      );
      expect(populatedCells).toBeGreaterThanOrEqual(4);
      expect(result.explanationBullets.some((b) => b.includes('Recommended workflow:'))).toBe(true);
    }
  );
});
