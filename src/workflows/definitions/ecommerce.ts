import {
  buildDefaultWorkflowSteps,
  buildWorkflowConfig,
  type LayeredFieldSpec,
  type PlatformWorkflowDefinition
} from '../base-workflow';

const VERSION_TS = 1735689600000;

function makeEcommerceWorkflow(params: {
  id: string;
  name: string;
  description: string;
  builtInTemplateId: PlatformWorkflowDefinition['builtInTemplateId'];
  domains: string[];
  urlPatterns: string[];
  pageMatchers: PlatformWorkflowDefinition['pageMatchers'];
  containerSelector: string;
  rowSelectors: string[];
  layeredFields: LayeredFieldSpec[];
  pagination: PlatformWorkflowDefinition['config']['pagination'];
  deduplicateKeys: string[];
  requiredFields: string[];
  compatibility: PlatformWorkflowDefinition['compatibility'];
  tags: string[];
}): PlatformWorkflowDefinition {
  return {
    id: params.id,
    name: params.name,
    description: params.description,
    category: 'ecommerce',
    platformGroup: 'E-Commerce',
    builtInTemplateId: params.builtInTemplateId,
    isBuiltIn: true,
    version: '1.0.0',
    urlPatterns: params.urlPatterns,
    domains: params.domains,
    pageMatchers: params.pageMatchers,
    rowSelectors: params.rowSelectors,
    layeredFields: params.layeredFields,
    deduplicateKeys: params.deduplicateKeys,
    validationRules: {
      minFieldsRatio: 0.45,
      requiredFields: params.requiredFields,
      minRowsForSuccess: 1,
      triggerUniversalFallbackOnIncomplete: true
    },
    compatibility: params.compatibility,
    icon: 'ShoppingBag',
    tags: params.tags,
    config: buildWorkflowConfig({
      workflowId: params.id,
      containerSelector: params.containerSelector,
      rowSelector: params.rowSelectors[0] ?? 'article',
      layeredFields: params.layeredFields,
      pagination: params.pagination,
      deduplicateKeys: params.deduplicateKeys
    }),
    steps: buildDefaultWorkflowSteps(params.pagination.mode, 'csv'),
    defaultExportFormat: 'csv',
    createdAt: VERSION_TS,
    updatedAt: VERSION_TS
  };
}

export const amazonWorkflow: PlatformWorkflowDefinition = makeEcommerceWorkflow({
  id: 'amazon',
  name: 'Amazon Product Catalog',
  description: 'Extracts product titles, prices, ratings, review counts, ASINs, badges, and links from Amazon search and category pages.',
  builtInTemplateId: 'wf-ecommerce-catalog',
  domains: ['amazon.com', 'amazon.co.uk', 'amazon.de', 'amazon.ca', 'amazon.in', 'amazon.co.jp', 'amazon.*'],
  urlPatterns: ['*://*.amazon.*/*'],
  pageMatchers: [
    { pathPattern: '^/s\\b', pageType: 'search-result', description: 'Amazon search results' },
    { pathPattern: '^/(b|gp/bestsellers|Best-Sellers)', pageType: 'listing', description: 'Category & bestseller listings' },
    { pathPattern: '/(dp|gp/product)/', pageType: 'detail', description: 'Product detail page' }
  ],
  containerSelector: 'div.s-main-slot, #zg-ordered-list, #dp-container',
  rowSelectors: [
    'div.s-main-slot > div[data-component-type="s-search-result"]',
    'div[data-asin]:not([data-asin=""])',
    '#zg-ordered-list > li.zg-item-immersion'
  ],
  layeredFields: [
    {
      key: 'title',
      name: 'Product Title',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['h2 a span', 'h2 span', '.a-size-medium.a-text-normal', '.p13n-sc-truncate'],
      semanticSelectors: ['h2 a', 'h2', '[itemprop="name"]'],
      structuredDataPaths: ['name'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'price',
      name: 'Price',
      dataType: 'currency',
      attribute: 'text',
      required: false,
      candidateSelectors: ['.a-price .a-offscreen', '.a-price-whole', '.p13n-sc-price'],
      semanticSelectors: ['[itemprop="price"]', '.price'],
      structuredDataPaths: ['offers.price'],
      universalPattern: 'price',
      normalizer: 'currency'
    },
    {
      key: 'rating',
      name: 'Rating',
      dataType: 'rating',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span[aria-label*="out of 5"]', '.a-icon-star-small .a-icon-alt', '.a-icon-alt'],
      semanticSelectors: ['[itemprop="ratingValue"]', '[aria-label*="stars" i]'],
      structuredDataPaths: ['aggregateRating.ratingValue'],
      universalPattern: 'rating',
      normalizer: 'rating'
    },
    {
      key: 'review_count',
      name: 'Reviews',
      dataType: 'number',
      attribute: 'text',
      required: false,
      candidateSelectors: ['a[href*="#customerReviews"] span', 'span[aria-label] + span.a-size-base', '.a-size-small .a-link-normal'],
      semanticSelectors: ['[itemprop="reviewCount"]', '[itemprop="ratingCount"]'],
      structuredDataPaths: ['aggregateRating.reviewCount'],
      universalPattern: 'review-count',
      normalizer: 'review-count'
    },
    {
      key: 'asin',
      name: 'ASIN',
      dataType: 'text',
      attribute: 'data',
      required: false,
      candidateSelectors: [':scope'],
      semanticSelectors: ['[data-asin]'],
      structuredDataPaths: ['sku'],
      universalPattern: 'text',
      normalizer: 'trim'
    },
    {
      key: 'product_url',
      name: 'Product URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['h2 a.a-link-normal', 'a.a-link-normal.s-no-outline', 'a[href*="/dp/"]'],
      semanticSelectors: ['h2 a[href]', 'a[href]'],
      structuredDataPaths: ['url'],
      universalPattern: 'url',
      normalizer: 'url'
    },
    {
      key: 'image_url',
      name: 'Image URL',
      dataType: 'image',
      attribute: 'src',
      required: false,
      candidateSelectors: ['img.s-image', '.a-section img'],
      semanticSelectors: ['img[src]', 'img[data-src]'],
      structuredDataPaths: ['image'],
      universalPattern: 'image',
      normalizer: 'url'
    },
    {
      key: 'badge',
      name: 'Badge',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['.a-badge-text', 'span.s-sponsored-label-info-icon'],
      semanticSelectors: ['.badge', '[aria-label*="Best Seller" i]'],
      structuredDataPaths: [],
      universalPattern: 'text',
      normalizer: 'whitespace'
    }
  ],
  pagination: {
    mode: 'next-button',
    selector: 'a.s-pagination-next:not(.s-pagination-disabled), li.a-last a, a[rel="next"]',
    maxPages: 10,
    delayMs: 900,
    stopOnDuplicateBatch: true,
    confidence: 92
  },
  deduplicateKeys: ['product_url', 'title'],
  requiredFields: ['title', 'product_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: false,
    rateLimitGuidance: 'Keep page delay >= 800ms and maxPages <= 10 to avoid automated traffic checks.',
    policyNotes: 'Operates strictly on visible browser DOM; stops cleanly if CAPTCHA verification appears.',
    knownLimitations: ['Sponsored slots may shift selector positions across A/B experiments.']
  },
  tags: ['amazon', 'ecommerce', 'products', 'prices', 'reviews']
});

export const ebayWorkflow: PlatformWorkflowDefinition = makeEcommerceWorkflow({
  id: 'ebay',
  name: 'eBay Marketplace Listings',
  description: 'Extracts listing titles, prices, shipping terms, item condition, seller metrics, and URLs from eBay search results.',
  builtInTemplateId: 'wf-price-comparison',
  domains: ['ebay.com', 'ebay.co.uk', 'ebay.de', 'ebay.ca', 'ebay.com.au'],
  urlPatterns: ['*://*.ebay.*/*'],
  pageMatchers: [
    { pathPattern: '^/sch/', pageType: 'search-result', description: 'eBay search results' },
    { pathPattern: '^/b/', pageType: 'listing', description: 'eBay category browse' },
    { pathPattern: '^/itm/', pageType: 'detail', description: 'Item detail page' }
  ],
  containerSelector: 'ul.srp-results, #srp-river-results',
  rowSelectors: ['ul.srp-results > li.s-item', 'li.s-card', '[data-testid="s-item"]'],
  layeredFields: [
    {
      key: 'title',
      name: 'Title',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['.s-item__title span', '.s-item__title', 'h3.s-item__title'],
      semanticSelectors: ['h3', 'h2', '[role="heading"]'],
      structuredDataPaths: ['name'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'price',
      name: 'Price',
      dataType: 'currency',
      attribute: 'text',
      required: false,
      candidateSelectors: ['.s-item__price', 'span.s-item__price'],
      semanticSelectors: ['[itemprop="price"]', '.price'],
      structuredDataPaths: ['offers.price'],
      universalPattern: 'price',
      normalizer: 'currency'
    },
    {
      key: 'shipping',
      name: 'Shipping',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['.s-item__shipping', '.s-item__freeXDays'],
      semanticSelectors: ['.shipping'],
      structuredDataPaths: [],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'condition',
      name: 'Condition',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['.s-item__subtitle .SECONDARY_INFO', '.SECONDARY_INFO'],
      semanticSelectors: ['[itemprop="itemCondition"]'],
      structuredDataPaths: ['offers.itemCondition'],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'seller',
      name: 'Seller Info',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['.s-item__seller-info-text'],
      semanticSelectors: ['.seller'],
      structuredDataPaths: [],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'item_url',
      name: 'Item URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['a.s-item__link'],
      semanticSelectors: ['a[href*="/itm/"]', 'a[href]'],
      structuredDataPaths: ['url'],
      universalPattern: 'url',
      normalizer: 'url'
    },
    {
      key: 'image_url',
      name: 'Image URL',
      dataType: 'image',
      attribute: 'src',
      required: false,
      candidateSelectors: ['.s-item__image-wrapper img', 'img.s-item__image-img'],
      semanticSelectors: ['img[src]'],
      structuredDataPaths: ['image'],
      universalPattern: 'image',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'next-button',
    selector: 'a.pagination__next, nav.pagination a[rel="next"]',
    maxPages: 15,
    delayMs: 700,
    stopOnDuplicateBatch: true,
    confidence: 94
  },
  deduplicateKeys: ['item_url', 'title'],
  requiredFields: ['title', 'item_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: false,
    rateLimitGuidance: 'Recommended delay 600-900ms between result pages.',
    policyNotes: 'Skips hidden placeholder "Shop on eBay" template nodes via deduplication/validation.',
    knownLimitations: ['Price ranges ("$10.00 to $25.00") parse the leading numeric value.']
  },
  tags: ['ebay', 'marketplace', 'auctions', 'prices']
});

export const walmartWorkflow: PlatformWorkflowDefinition = makeEcommerceWorkflow({
  id: 'walmart',
  name: 'Walmart Product Search',
  description: 'Extracts Walmart product titles, prices, ratings, review counts, fulfillment badges, and product links.',
  builtInTemplateId: 'wf-ecommerce-catalog',
  domains: ['walmart.com', 'walmart.ca'],
  urlPatterns: ['*://*.walmart.com/*', '*://*.walmart.ca/*'],
  pageMatchers: [
    { pathPattern: '^/search', pageType: 'search-result', description: 'Walmart search results' },
    { pathPattern: '^/browse/', pageType: 'listing', description: 'Category browse page' },
    { pathPattern: '^/ip/', pageType: 'detail', description: 'Product detail page' }
  ],
  containerSelector: '[data-testid="item-stack"], main',
  rowSelectors: [
    '[data-testid="list-view"] > div',
    '[data-item-id]',
    'div[data-testid="item-stack"] > div'
  ],
  layeredFields: [
    {
      key: 'title',
      name: 'Product Title',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['span[data-automation-id="product-title"]', 'a span.normal', 'h3'],
      semanticSelectors: ['h2', 'h3', '[itemprop="name"]'],
      structuredDataPaths: ['name'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'price',
      name: 'Price',
      dataType: 'currency',
      attribute: 'text',
      required: false,
      candidateSelectors: ['[data-automation-id="product-price"] .f2', '[data-automation-id="product-price"] span'],
      semanticSelectors: ['[itemprop="price"]'],
      structuredDataPaths: ['offers.price'],
      universalPattern: 'price',
      normalizer: 'currency'
    },
    {
      key: 'rating',
      name: 'Rating',
      dataType: 'rating',
      attribute: 'text',
      required: false,
      candidateSelectors: ['[data-testid="product-reviews"] span.w_iUH7', 'span[aria-label*="out of 5"]'],
      semanticSelectors: ['[itemprop="ratingValue"]'],
      structuredDataPaths: ['aggregateRating.ratingValue'],
      universalPattern: 'rating',
      normalizer: 'rating'
    },
    {
      key: 'review_count',
      name: 'Review Count',
      dataType: 'number',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span[data-testid="product-reviews"]'],
      semanticSelectors: ['[itemprop="reviewCount"]'],
      structuredDataPaths: ['aggregateRating.reviewCount'],
      universalPattern: 'review-count',
      normalizer: 'review-count'
    },
    {
      key: 'fulfillment',
      name: 'Fulfillment',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['[data-automation-id="fulfillment-badge"]', '.fulfillment-text'],
      semanticSelectors: ['.badge'],
      structuredDataPaths: [],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'product_url',
      name: 'Product URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['a[link-identifier]', 'a[href*="/ip/"]'],
      semanticSelectors: ['a[href]'],
      structuredDataPaths: ['url'],
      universalPattern: 'url',
      normalizer: 'url'
    },
    {
      key: 'image_url',
      name: 'Image URL',
      dataType: 'image',
      attribute: 'src',
      required: false,
      candidateSelectors: ['img[data-testid="productTileImage"]', 'img'],
      semanticSelectors: ['img[src]'],
      structuredDataPaths: ['image'],
      universalPattern: 'image',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'next-button',
    selector: 'a[data-testid="NextPage"], a[aria-label="Next Page"]',
    maxPages: 10,
    delayMs: 900,
    stopOnDuplicateBatch: true,
    confidence: 88
  },
  deduplicateKeys: ['product_url', 'title'],
  requiredFields: ['title', 'product_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: true,
    rateLimitGuidance: 'Use >= 900ms delay; Walmart actively monitors rapid page transitions.',
    policyNotes: 'Stops cleanly if bot challenge ("Robot or human?") appears.',
    knownLimitations: ['Dynamic Next.js hydration may delay price badges briefly.']
  },
  tags: ['walmart', 'retail', 'grocery', 'ecommerce']
});

export const etsyWorkflow: PlatformWorkflowDefinition = makeEcommerceWorkflow({
  id: 'etsy',
  name: 'Etsy Marketplace Listings',
  description: 'Extracts handmade/vintage product titles, prices, shop names, ratings, review counts, and listing URLs from Etsy.',
  builtInTemplateId: 'wf-ecommerce-catalog',
  domains: ['etsy.com'],
  urlPatterns: ['*://*.etsy.com/*'],
  pageMatchers: [
    { pathPattern: '^/search', pageType: 'search-result', description: 'Etsy search results' },
    { pathPattern: '^/c/', pageType: 'listing', description: 'Category browse' },
    { pathPattern: '^/listing/', pageType: 'detail', description: 'Listing detail page' }
  ],
  containerSelector: 'ol.wt-grid, ul.wt-grid',
  rowSelectors: ['li.wt-list-unstyled .v2-listing-card', 'div.v2-listing-card', '[data-listing-id]'],
  layeredFields: [
    {
      key: 'title',
      name: 'Listing Title',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['h3.v2-listing-card__title', '.v2-listing-card__info h3'],
      semanticSelectors: ['h3', 'h2', '[itemprop="name"]'],
      structuredDataPaths: ['name'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'price',
      name: 'Price',
      dataType: 'currency',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span.currency-value', '.lc-price .currency-value'],
      semanticSelectors: ['[itemprop="price"]'],
      structuredDataPaths: ['offers.price'],
      universalPattern: 'price',
      normalizer: 'currency'
    },
    {
      key: 'shop_name',
      name: 'Shop Name',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['p.wt-text-caption span.wt-text-truncate', '.v2-listing-card__shop p'],
      semanticSelectors: ['.shop-name'],
      structuredDataPaths: ['brand.name'],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'rating',
      name: 'Rating',
      dataType: 'rating',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span.wt-display-inline-block[aria-label*="out of 5"]', 'input[name="rating"]'],
      semanticSelectors: ['[itemprop="ratingValue"]'],
      structuredDataPaths: ['aggregateRating.ratingValue'],
      universalPattern: 'rating',
      normalizer: 'rating'
    },
    {
      key: 'review_count',
      name: 'Review Count',
      dataType: 'number',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span.wt-text-caption:has(+ *)', '.v2-listing-card__rating span'],
      semanticSelectors: ['[itemprop="reviewCount"]'],
      structuredDataPaths: ['aggregateRating.reviewCount'],
      universalPattern: 'review-count',
      normalizer: 'review-count'
    },
    {
      key: 'listing_url',
      name: 'Listing URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['a.listing-link'],
      semanticSelectors: ['a[href*="/listing/"]', 'a[href]'],
      structuredDataPaths: ['url'],
      universalPattern: 'url',
      normalizer: 'url'
    },
    {
      key: 'image_url',
      name: 'Image URL',
      dataType: 'image',
      attribute: 'src',
      required: false,
      candidateSelectors: ['img[data-listing-card-listing-image]', 'img.wt-width-full'],
      semanticSelectors: ['img[src]'],
      structuredDataPaths: ['image'],
      universalPattern: 'image',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'numbered-links',
    selector: 'nav[aria-label="Pagination"] a[data-page-next], a[rel="next"]',
    maxPages: 12,
    delayMs: 750,
    stopOnDuplicateBatch: true,
    confidence: 88
  },
  deduplicateKeys: ['listing_url', 'title'],
  requiredFields: ['title', 'listing_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: false,
    rateLimitGuidance: 'Delay 750ms+ between pages.',
    policyNotes: 'Extracts public search/category cards only; respects anti-bot interstitials.',
    knownLimitations: ['Currency converts to the active storefront currency displayed in DOM.']
  },
  tags: ['etsy', 'handmade', 'marketplace', 'shops']
});

export const aliexpressWorkflow: PlatformWorkflowDefinition = makeEcommerceWorkflow({
  id: 'aliexpress',
  name: 'AliExpress Product Search',
  description: 'Extracts product titles, prices, order volumes, store names, ratings, and product links from AliExpress listings.',
  builtInTemplateId: 'wf-ecommerce-catalog',
  domains: ['aliexpress.com', 'aliexpress.us'],
  urlPatterns: ['*://*.aliexpress.com/*', '*://*.aliexpress.us/*'],
  pageMatchers: [
    { pathPattern: '^/(w/wholesale|af/|category/)', pageType: 'search-result', description: 'AliExpress search results' },
    { pathPattern: '^/item/', pageType: 'detail', description: 'Product detail page' }
  ],
  containerSelector: '#card-list, .search-card-item',
  rowSelectors: ['#card-list > div', '.search-item-card-wrapper-gallery', 'a.search-card-item'],
  layeredFields: [
    {
      key: 'title',
      name: 'Product Title',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['h3', '[class*="title"]', 'a[title]'],
      semanticSelectors: ['h3', 'h2', '[itemprop="name"]'],
      structuredDataPaths: ['name'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'price',
      name: 'Price',
      dataType: 'currency',
      attribute: 'text',
      required: false,
      candidateSelectors: ['[class*="price-sale"]', '[class*="price-current"]', '.price'],
      semanticSelectors: ['[itemprop="price"]'],
      structuredDataPaths: ['offers.price'],
      universalPattern: 'price',
      normalizer: 'currency'
    },
    {
      key: 'orders_sold',
      name: 'Orders Sold',
      dataType: 'number',
      attribute: 'text',
      required: false,
      candidateSelectors: ['[class*="trade"]', 'span:has-text("sold")'],
      semanticSelectors: [],
      structuredDataPaths: [],
      universalPattern: 'review-count',
      normalizer: 'number'
    },
    {
      key: 'rating',
      name: 'Rating',
      dataType: 'rating',
      attribute: 'text',
      required: false,
      candidateSelectors: ['[class*="star-view"]', '[class*="evaluation"]'],
      semanticSelectors: ['[itemprop="ratingValue"]'],
      structuredDataPaths: ['aggregateRating.ratingValue'],
      universalPattern: 'rating',
      normalizer: 'rating'
    },
    {
      key: 'store_name',
      name: 'Store Name',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['[class*="store-name"]', 'a[href*="/store/"]'],
      semanticSelectors: [],
      structuredDataPaths: [],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'product_url',
      name: 'Product URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['a[href*="/item/"]', ':scope'],
      semanticSelectors: ['a[href]'],
      structuredDataPaths: ['url'],
      universalPattern: 'url',
      normalizer: 'url'
    },
    {
      key: 'image_url',
      name: 'Image URL',
      dataType: 'image',
      attribute: 'src',
      required: false,
      candidateSelectors: ['img[class*="img"]', 'img'],
      semanticSelectors: ['img[src]'],
      structuredDataPaths: ['image'],
      universalPattern: 'image',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'next-button',
    selector: 'button.comet-pagination-next, li.comet-pagination-next button, a[aria-label*="Next"]',
    maxPages: 10,
    delayMs: 1000,
    stopOnDuplicateBatch: true,
    confidence: 84
  },
  deduplicateKeys: ['product_url', 'title'],
  requiredFields: ['title', 'product_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: true,
    rateLimitGuidance: 'Use >= 1000ms delay; AliExpress uses hashed CSS classes and anti-bot sliders.',
    policyNotes: 'Halts immediately if slider verification appears; relies on semantic & universal fallbacks when class hashes rotate.',
    knownLimitations: ['Obfuscated CSS hashes require semantic/universal fallback on some locales.']
  },
  tags: ['aliexpress', 'wholesale', 'ecommerce', 'products']
});

export const bestbuyWorkflow: PlatformWorkflowDefinition = makeEcommerceWorkflow({
  id: 'bestbuy',
  name: 'Best Buy Electronics Catalog',
  description: 'Extracts electronics titles, prices, savings, SKUs, ratings, review counts, and availability from Best Buy.',
  builtInTemplateId: 'wf-ecommerce-catalog',
  domains: ['bestbuy.com', 'bestbuy.ca'],
  urlPatterns: ['*://*.bestbuy.com/*', '*://*.bestbuy.ca/*'],
  pageMatchers: [
    { pathPattern: '^/site/searchpage', pageType: 'search-result', description: 'Best Buy search results' },
    { pathPattern: '^/site/.*\\.c', pageType: 'listing', description: 'Category listing' },
    { pathPattern: '^/site/.*\\.p', pageType: 'detail', description: 'Product detail page' }
  ],
  containerSelector: 'ol.sku-item-list, #main-results',
  rowSelectors: ['li.sku-item', 'li.product-list-item', '[data-sku-id]'],
  layeredFields: [
    {
      key: 'title',
      name: 'Product Title',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['h4.sku-title a', '.sku-header a', 'h2.product-title'],
      semanticSelectors: ['h4 a', 'h3 a', '[itemprop="name"]'],
      structuredDataPaths: ['name'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'price',
      name: 'Price',
      dataType: 'currency',
      attribute: 'text',
      required: false,
      candidateSelectors: ['.priceView-customer-price span[aria-hidden="true"]', '.priceView-hero-price span'],
      semanticSelectors: ['[itemprop="price"]'],
      structuredDataPaths: ['offers.price'],
      universalPattern: 'price',
      normalizer: 'currency'
    },
    {
      key: 'sku',
      name: 'SKU',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['.sku-value', '[data-sku-id]'],
      semanticSelectors: ['[itemprop="sku"]'],
      structuredDataPaths: ['sku'],
      universalPattern: 'text',
      normalizer: 'trim'
    },
    {
      key: 'rating',
      name: 'Rating',
      dataType: 'rating',
      attribute: 'text',
      required: false,
      candidateSelectors: ['.c-ratings-reviews .visually-hidden', 'p.visually-hidden'],
      semanticSelectors: ['[itemprop="ratingValue"]'],
      structuredDataPaths: ['aggregateRating.ratingValue'],
      universalPattern: 'rating',
      normalizer: 'rating'
    },
    {
      key: 'review_count',
      name: 'Reviews',
      dataType: 'number',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span.c-reviews', '.c-reviews-v4'],
      semanticSelectors: ['[itemprop="reviewCount"]'],
      structuredDataPaths: ['aggregateRating.reviewCount'],
      universalPattern: 'review-count',
      normalizer: 'review-count'
    },
    {
      key: 'product_url',
      name: 'Product URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['h4.sku-title a', '.sku-header a'],
      semanticSelectors: ['a[href]'],
      structuredDataPaths: ['url'],
      universalPattern: 'url',
      normalizer: 'url'
    },
    {
      key: 'image_url',
      name: 'Image URL',
      dataType: 'image',
      attribute: 'src',
      required: false,
      candidateSelectors: ['img.product-image'],
      semanticSelectors: ['img[src]'],
      structuredDataPaths: ['image'],
      universalPattern: 'image',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'next-button',
    selector: 'a.sku-list-page-next, a[aria-label="Next page"]',
    maxPages: 12,
    delayMs: 800,
    stopOnDuplicateBatch: true,
    confidence: 92
  },
  deduplicateKeys: ['sku', 'product_url'],
  requiredFields: ['title', 'product_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: true,
    rateLimitGuidance: 'Wait >= 800ms between pages; select country site prior to extraction.',
    policyNotes: 'Operates on loaded storefront HTML; skips cart-only hidden prices.',
    knownLimitations: ['"See price in cart" items do not expose numeric price in listing cards.']
  },
  tags: ['bestbuy', 'electronics', 'sku', 'ecommerce']
});

export const targetWorkflow: PlatformWorkflowDefinition = makeEcommerceWorkflow({
  id: 'target',
  name: 'Target Retail Catalog',
  description: 'Extracts product names, brands, prices, ratings, fulfillment availability, and URLs from Target search and category pages.',
  builtInTemplateId: 'wf-ecommerce-catalog',
  domains: ['target.com'],
  urlPatterns: ['*://*.target.com/*'],
  pageMatchers: [
    { pathPattern: '^/s\\b', pageType: 'search-result', description: 'Target search results' },
    { pathPattern: '^/c/', pageType: 'listing', description: 'Target category browse' },
    { pathPattern: '^/p/', pageType: 'detail', description: 'Product detail page' }
  ],
  containerSelector: '[data-test="product-grid"], main',
  rowSelectors: ['[data-test="@web/ProductCard/ProductCardVariantDefault"]', '[data-test="product-card"]', 'div[data-test="@web/site-top-of-funnel/ProductCardWrapper"]'],
  layeredFields: [
    {
      key: 'title',
      name: 'Product Title',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['a[data-test="product-title"]', '[data-test="product-title"]'],
      semanticSelectors: ['h3', 'a[href*="/p/"]', '[itemprop="name"]'],
      structuredDataPaths: ['name'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'price',
      name: 'Price',
      dataType: 'currency',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span[data-test="current-price"]', '[data-test="product-price"]'],
      semanticSelectors: ['[itemprop="price"]'],
      structuredDataPaths: ['offers.price'],
      universalPattern: 'price',
      normalizer: 'currency'
    },
    {
      key: 'brand',
      name: 'Brand',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['a[data-test="product-brand"]', '[data-test="@web/ProductCard/ProductCardBrand"]'],
      semanticSelectors: ['[itemprop="brand"]'],
      structuredDataPaths: ['brand.name'],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'rating',
      name: 'Rating',
      dataType: 'rating',
      attribute: 'text',
      required: false,
      candidateSelectors: ['[data-test="ratings"] span', 'span[aria-label*="out of 5"]'],
      semanticSelectors: ['[itemprop="ratingValue"]'],
      structuredDataPaths: ['aggregateRating.ratingValue'],
      universalPattern: 'rating',
      normalizer: 'rating'
    },
    {
      key: 'review_count',
      name: 'Review Count',
      dataType: 'number',
      attribute: 'text',
      required: false,
      candidateSelectors: ['[data-test="rating-count"]'],
      semanticSelectors: ['[itemprop="reviewCount"]'],
      structuredDataPaths: ['aggregateRating.reviewCount'],
      universalPattern: 'review-count',
      normalizer: 'review-count'
    },
    {
      key: 'product_url',
      name: 'Product URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['a[data-test="product-title"]', 'a[href*="/p/"]'],
      semanticSelectors: ['a[href]'],
      structuredDataPaths: ['url'],
      universalPattern: 'url',
      normalizer: 'url'
    },
    {
      key: 'image_url',
      name: 'Image URL',
      dataType: 'image',
      attribute: 'src',
      required: false,
      candidateSelectors: ['picture img', 'img'],
      semanticSelectors: ['img[src]'],
      structuredDataPaths: ['image'],
      universalPattern: 'image',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'next-button',
    selector: 'button[data-test="next"], a[aria-label="next page"]',
    maxPages: 10,
    delayMs: 850,
    stopOnDuplicateBatch: true,
    confidence: 89
  },
  deduplicateKeys: ['product_url', 'title'],
  requiredFields: ['title', 'product_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: true,
    rateLimitGuidance: 'Delay >= 850ms; scroll slightly before pagination on lazy-rendered grids.',
    policyNotes: 'Uses Target data-test attributes with semantic fallback if attributes change.',
    knownLimitations: ['Store-specific inventory requires store selection in browser session.']
  },
  tags: ['target', 'retail', 'ecommerce', 'products']
});

export const ECOMMERCE_WORKFLOWS: PlatformWorkflowDefinition[] = [
  amazonWorkflow,
  ebayWorkflow,
  walmartWorkflow,
  etsyWorkflow,
  aliexpressWorkflow,
  bestbuyWorkflow,
  targetWorkflow
];
