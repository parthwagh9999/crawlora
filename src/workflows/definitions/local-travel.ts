import {
  buildDefaultWorkflowSteps,
  buildWorkflowConfig,
  type LayeredFieldSpec,
  type PlatformWorkflowDefinition
} from '../base-workflow';

const VERSION_TS = 1735689600000;

function makeLocalTravelWorkflow(params: {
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
    category: 'directory',
    platformGroup: 'Local & Travel',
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
    icon: 'MapPin',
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

export const yelpWorkflow: PlatformWorkflowDefinition = makeLocalTravelWorkflow({
  id: 'yelp',
  name: 'Yelp Local Business Directory',
  description: 'Extracts business names, star ratings, review counts, price tiers, categories, neighborhoods, and profile URLs from Yelp.',
  builtInTemplateId: 'wf-business-directory',
  domains: ['yelp.com', 'yelp.co.uk', 'yelp.ca'],
  urlPatterns: ['*://*.yelp.com/*', '*://*.yelp.co.uk/*', '*://*.yelp.ca/*'],
  pageMatchers: [
    { pathPattern: '^/search', pageType: 'search-result', description: 'Yelp search results' },
    { pathPattern: '^/c/', pageType: 'directory', description: 'Yelp category directory' },
    { pathPattern: '^/biz/', pageType: 'detail', description: 'Business detail page' }
  ],
  containerSelector: 'ul.list__09f24__ynIEd, main',
  rowSelectors: [
    '[data-testid="serp-ia-card"]',
    'li div[class*="container__"] h3',
    'div[itemtype*="LocalBusiness"]'
  ],
  layeredFields: [
    {
      key: 'business_name',
      name: 'Business Name',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['h3 a', 'a[href*="/biz/"]', 'span[class*="businessName"]'],
      semanticSelectors: ['h3', 'h2', '[itemprop="name"]'],
      structuredDataPaths: ['name'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'rating',
      name: 'Rating',
      dataType: 'rating',
      attribute: 'text',
      required: false,
      candidateSelectors: ['div[role="img"][aria-label*="star"]', '[aria-label*="star rating"]'],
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
      candidateSelectors: ['span[class*="reviewCount"]', 'a[href*="#reviews"]'],
      semanticSelectors: ['[itemprop="reviewCount"]'],
      structuredDataPaths: ['aggregateRating.reviewCount'],
      universalPattern: 'review-count',
      normalizer: 'review-count'
    },
    {
      key: 'price_tier',
      name: 'Price Tier',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span.priceRange__09f24__mmOuH', '[class*="priceRange"]'],
      semanticSelectors: ['[itemprop="priceRange"]'],
      structuredDataPaths: ['priceRange'],
      universalPattern: 'text',
      normalizer: 'trim'
    },
    {
      key: 'categories',
      name: 'Categories',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['[class*="priceCategory"] button', 'a[href*="/search?cflt="]'],
      semanticSelectors: ['.categories'],
      structuredDataPaths: ['servesCuisine'],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'phone',
      name: 'Phone',
      dataType: 'phone',
      attribute: 'text',
      required: false,
      candidateSelectors: ['p[class*="phone"]', 'a[href^="tel:"]'],
      semanticSelectors: ['[itemprop="telephone"]', 'a[href^="tel:"]'],
      structuredDataPaths: ['telephone'],
      universalPattern: 'phone',
      normalizer: 'phone'
    },
    {
      key: 'address',
      name: 'Address',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['address', 'p[class*="secondaryAttributes"]'],
      semanticSelectors: ['address', '[itemprop="address"]'],
      structuredDataPaths: ['address.streetAddress'],
      universalPattern: 'address',
      normalizer: 'whitespace'
    },
    {
      key: 'business_url',
      name: 'Business URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['h3 a[href*="/biz/"]', 'a[href*="/biz/"]'],
      semanticSelectors: ['a[href]'],
      structuredDataPaths: ['url'],
      universalPattern: 'url',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'next-button',
    selector: 'a.next-link, a[aria-label="Next"]',
    maxPages: 10,
    delayMs: 900,
    stopOnDuplicateBatch: true,
    confidence: 90
  },
  deduplicateKeys: ['business_url', 'business_name'],
  requiredFields: ['business_name', 'business_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: true,
    rateLimitGuidance: 'Keep delay >= 900ms; Yelp limits rapid unauthenticated paging.',
    policyNotes: 'Sponsored results are preserved alongside organic results; halts on verification gates.',
    knownLimitations: ['Phone and full street address may only appear on detail pages for some categories.']
  },
  tags: ['yelp', 'local', 'businesses', 'restaurants', 'reviews']
});

export const googleMapsWorkflow: PlatformWorkflowDefinition = makeLocalTravelWorkflow({
  id: 'google_maps',
  name: 'Google Maps Places Feed',
  description: 'Extracts place names, ratings, review counts, categories, addresses, phone numbers, and place URLs via inner feed scrolling.',
  builtInTemplateId: 'wf-business-directory',
  domains: ['google.com/maps', 'maps.google.com'],
  urlPatterns: ['*://*.google.com/maps*', '*://maps.google.com/*'],
  pageMatchers: [
    { pathPattern: '^/maps/search/', pageType: 'search-result', description: 'Google Maps search feed' },
    { pathPattern: '^/maps/place/', pageType: 'detail', description: 'Google Maps place details' }
  ],
  containerSelector: 'div[role="feed"]',
  rowSelectors: ['div[role="feed"] > div > div[jsaction]', 'div.Nv2PK', '[role="article"]'],
  layeredFields: [
    {
      key: 'place_name',
      name: 'Place Name',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['div.qBF1Pd', '.fontHeadlineSmall', 'a.hfpxzc'],
      semanticSelectors: ['[role="heading"]', 'h3', 'h2'],
      structuredDataPaths: ['name'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'rating',
      name: 'Rating',
      dataType: 'rating',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span.MW4etd', 'span[role="img"][aria-label*="stars"]'],
      semanticSelectors: ['[aria-label*="stars" i]'],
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
      candidateSelectors: ['span.UY7F9'],
      semanticSelectors: ['[aria-label*="reviews" i]'],
      structuredDataPaths: ['aggregateRating.reviewCount'],
      universalPattern: 'review-count',
      normalizer: 'review-count'
    },
    {
      key: 'category',
      name: 'Category',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['div.W4Efsd span:first-child', '.fontBodyMedium > div:first-child'],
      semanticSelectors: [],
      structuredDataPaths: [],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'address',
      name: 'Address',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['div.W4Efsd:nth-of-type(2)', 'button[data-item-id="address"]'],
      semanticSelectors: ['address'],
      structuredDataPaths: ['address'],
      universalPattern: 'address',
      normalizer: 'whitespace'
    },
    {
      key: 'phone',
      name: 'Phone',
      dataType: 'phone',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span.UsdlK', 'button[data-item-id^="phone"]'],
      semanticSelectors: ['a[href^="tel:"]'],
      structuredDataPaths: ['telephone'],
      universalPattern: 'phone',
      normalizer: 'phone'
    },
    {
      key: 'place_url',
      name: 'Place URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['a.hfpxzc', 'a[href*="/maps/place/"]'],
      semanticSelectors: ['a[href]'],
      structuredDataPaths: ['url'],
      universalPattern: 'url',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'inner-scroll',
    scrollContainerSelector: 'div[role="feed"]',
    maxPages: 15,
    delayMs: 800,
    scrollStepPx: 520,
    stopOnDuplicateBatch: true,
    confidence: 92
  },
  deduplicateKeys: ['place_url', 'place_name'],
  requiredFields: ['place_name'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: true,
    rateLimitGuidance: 'Uses inner-scroll inside div[role="feed"] with DOM stabilization.',
    policyNotes: 'Stops automatically at "You\'ve reached the end of the list." marker.',
    knownLimitations: ['Website links and full opening hours appear inside the side-detail panel rather than list cards.']
  },
  tags: ['google_maps', 'places', 'local', 'leads', 'inner-scroll']
});

export const tripadvisorWorkflow: PlatformWorkflowDefinition = makeLocalTravelWorkflow({
  id: 'tripadvisor',
  name: 'TripAdvisor Restaurants & Attractions',
  description: 'Extracts venue names, bubble ratings, review counts, price ranges, cuisines/categories, and listing URLs from TripAdvisor.',
  builtInTemplateId: 'wf-restaurant-listings',
  domains: ['tripadvisor.com', 'tripadvisor.co.uk', 'tripadvisor.in'],
  urlPatterns: ['*://*.tripadvisor.*/*'],
  pageMatchers: [
    { pathPattern: '^/(Restaurants|Hotels|Attractions)-', pageType: 'listing', description: 'TripAdvisor city listings' },
    { pathPattern: '^/Search', pageType: 'search-result', description: 'TripAdvisor search' },
    { pathPattern: '_Review-', pageType: 'detail', description: 'Venue review & detail page' }
  ],
  containerSelector: '[data-test-target="restaurants-list"], main',
  rowSelectors: [
    '[data-test-target="restaurants-list"] > div',
    'div[data-automation="hotel-card"]',
    'div[data-test="SL_listing_card"]'
  ],
  layeredFields: [
    {
      key: 'name',
      name: 'Venue Name',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['a[href*="_Review-"]', '.listing_title a', 'h3'],
      semanticSelectors: ['h3', 'h2', '[itemprop="name"]'],
      structuredDataPaths: ['name'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'rating',
      name: 'Rating',
      dataType: 'rating',
      attribute: 'text',
      required: false,
      candidateSelectors: ['svg[aria-label*="bubbles"]', 'span[class*="ui_bubble_rating"]'],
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
      candidateSelectors: ['a[href*="#REVIEWS"]', 'span[class*="reviewCount"]'],
      semanticSelectors: ['[itemprop="reviewCount"]'],
      structuredDataPaths: ['aggregateRating.reviewCount'],
      universalPattern: 'review-count',
      normalizer: 'review-count'
    },
    {
      key: 'category',
      name: 'Category / Cuisine',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span[class*="cuisines"]', '.item.cuisine'],
      semanticSelectors: ['[itemprop="servesCuisine"]'],
      structuredDataPaths: ['servesCuisine'],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'price_range',
      name: 'Price Range',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span[class*="price"]', '.price'],
      semanticSelectors: ['[itemprop="priceRange"]'],
      structuredDataPaths: ['priceRange'],
      universalPattern: 'price',
      normalizer: 'whitespace'
    },
    {
      key: 'listing_url',
      name: 'Listing URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['a[href*="_Review-"]'],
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
      candidateSelectors: ['img'],
      semanticSelectors: ['img[src]'],
      structuredDataPaths: ['image'],
      universalPattern: 'image',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'next-button',
    selector: 'a[data-smoke-attr="pagination-next-arrow"], a.nav.next, a[aria-label="Next page"]',
    maxPages: 12,
    delayMs: 900,
    stopOnDuplicateBatch: true,
    confidence: 88
  },
  deduplicateKeys: ['listing_url', 'name'],
  requiredFields: ['name', 'listing_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: true,
    rateLimitGuidance: 'Keep delay >= 900ms between result pages.',
    policyNotes: 'Stops cleanly on anti-bot checks; extracts public directory cards only.',
    knownLimitations: ['Ranking position numbers may be prefixed to venue names and are trimmed automatically.']
  },
  tags: ['tripadvisor', 'restaurants', 'hotels', 'travel', 'reviews']
});

export const bookingWorkflow: PlatformWorkflowDefinition = makeLocalTravelWorkflow({
  id: 'booking',
  name: 'Booking.com Hotel & Stay Listings',
  description: 'Extracts property names, nightly/total prices, review scores, review counts, locations, and cancellation info from Booking.com.',
  builtInTemplateId: 'wf-business-directory',
  domains: ['booking.com'],
  urlPatterns: ['*://*.booking.com/*'],
  pageMatchers: [
    { pathPattern: '^/searchresults', pageType: 'search-result', description: 'Booking.com property search' },
    { pathPattern: '^/hotel/', pageType: 'detail', description: 'Property detail page' }
  ],
  containerSelector: '[data-testid="property-card-container"], #search_results_table',
  rowSelectors: ['div[data-testid="property-card"]', '.sr_property_block'],
  layeredFields: [
    {
      key: 'property_name',
      name: 'Property Name',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['[data-testid="title"]', 'h3 a'],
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
      candidateSelectors: ['[data-testid="price-and-discounted-price"]', '.prco-valign-middle-helper'],
      semanticSelectors: ['[itemprop="price"]'],
      structuredDataPaths: ['offers.price'],
      universalPattern: 'price',
      normalizer: 'currency'
    },
    {
      key: 'rating_score',
      name: 'Review Score',
      dataType: 'rating',
      attribute: 'text',
      required: false,
      candidateSelectors: ['[data-testid="review-score"] > div:first-child', '.bui-review-score__badge'],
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
      candidateSelectors: ['[data-testid="review-score"] > div:nth-child(2) > div:nth-child(2)'],
      semanticSelectors: ['[itemprop="reviewCount"]'],
      structuredDataPaths: ['aggregateRating.reviewCount'],
      universalPattern: 'review-count',
      normalizer: 'review-count'
    },
    {
      key: 'location',
      name: 'Location',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['[data-testid="address"]', '[data-testid="distance"]'],
      semanticSelectors: ['address'],
      structuredDataPaths: ['address'],
      universalPattern: 'address',
      normalizer: 'whitespace'
    },
    {
      key: 'property_url',
      name: 'Property URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['a[data-testid="title-link"]', 'a[href*="/hotel/"]'],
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
      candidateSelectors: ['img[data-testid="image"]', 'img'],
      semanticSelectors: ['img[src]'],
      structuredDataPaths: ['image'],
      universalPattern: 'image',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'load-more',
    selector: 'button:has-text("Load more results"), button[data-testid="load-more-results"]',
    maxPages: 12,
    delayMs: 850,
    stopOnDuplicateBatch: true,
    confidence: 90
  },
  deduplicateKeys: ['property_url', 'property_name'],
  requiredFields: ['property_name', 'property_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: true,
    rateLimitGuidance: 'Uses Load More button with DOM stabilization.',
    policyNotes: 'Extracts displayed prices for the user-selected check-in/out dates and currency.',
    knownLimitations: ['Prices vary by date range and guest count configured in the search bar.']
  },
  tags: ['booking', 'hotels', 'travel', 'lodging']
});

export const airbnbWorkflow: PlatformWorkflowDefinition = makeLocalTravelWorkflow({
  id: 'airbnb',
  name: 'Airbnb Stay Listings',
  description: 'Extracts listing titles, nightly/total prices, ratings, review counts, host badges, and listing URLs from Airbnb search.',
  builtInTemplateId: 'wf-business-directory',
  domains: ['airbnb.com', 'airbnb.co.uk', 'airbnb.ca'],
  urlPatterns: ['*://*.airbnb.*/*'],
  pageMatchers: [
    { pathPattern: '^/s/', pageType: 'search-result', description: 'Airbnb stay search results' },
    { pathPattern: '^/rooms/', pageType: 'detail', description: 'Airbnb listing detail page' }
  ],
  containerSelector: '[data-testid="card-container"], main',
  rowSelectors: ['div[itemprop="itemListElement"]', 'div[data-testid="card-container"]'],
  layeredFields: [
    {
      key: 'title',
      name: 'Listing Title',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['div[data-testid="listing-card-title"]', 'span[data-testid="listing-card-name"]'],
      semanticSelectors: ['[itemprop="name"]', 'h3', 'h2'],
      structuredDataPaths: ['name'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'subtitle',
      name: 'Subtitle',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['div[data-testid="listing-card-subtitle"]'],
      semanticSelectors: [],
      structuredDataPaths: ['description'],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'price_per_night',
      name: 'Price',
      dataType: 'currency',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span._1y74zjx', 'div[data-testid="price-availability-row"] span'],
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
      candidateSelectors: ['span[aria-label*="out of 5"]', 'span.r4a59j5'],
      semanticSelectors: ['[itemprop="ratingValue"]'],
      structuredDataPaths: ['aggregateRating.ratingValue'],
      universalPattern: 'rating',
      normalizer: 'rating'
    },
    {
      key: 'listing_url',
      name: 'Listing URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['a[href*="/rooms/"]', 'meta[itemprop="url"]'],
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
      candidateSelectors: ['img[data-original-uri]', 'picture img', 'img'],
      semanticSelectors: ['img[src]'],
      structuredDataPaths: ['image'],
      universalPattern: 'image',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'next-button',
    selector: 'a[aria-label="Next"], nav[aria-label="Search results pagination"] a[rel="next"]',
    maxPages: 12,
    delayMs: 900,
    stopOnDuplicateBatch: true,
    confidence: 88
  },
  deduplicateKeys: ['listing_url', 'title'],
  requiredFields: ['title', 'listing_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: true,
    rateLimitGuidance: 'Wait >= 900ms between pagination clicks.',
    policyNotes: 'Reads Microdata itemListElement and card testids cleanly.',
    knownLimitations: ['Map pan/zoom updates visible results dynamically.']
  },
  tags: ['airbnb', 'rentals', 'travel', 'lodging']
});

export const LOCAL_TRAVEL_WORKFLOWS: PlatformWorkflowDefinition[] = [
  yelpWorkflow,
  googleMapsWorkflow,
  tripadvisorWorkflow,
  bookingWorkflow,
  airbnbWorkflow
];
