import {
  buildDefaultWorkflowSteps,
  buildWorkflowConfig,
  type LayeredFieldSpec,
  type PlatformWorkflowDefinition
} from '../base-workflow';

const VERSION_TS = 1735689600000;

function makeRealEstateWorkflow(params: {
  id: string;
  name: string;
  description: string;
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
    category: 'realestate',
    platformGroup: 'Real Estate',
    builtInTemplateId: 'wf-real-estate-listings',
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
    icon: 'Home',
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

export const zillowWorkflow: PlatformWorkflowDefinition = makeRealEstateWorkflow({
  id: 'zillow',
  name: 'Zillow Property Listings',
  description: 'Extracts home prices, street addresses, bedrooms, bathrooms, square footage, listing status, and property URLs from Zillow.',
  domains: ['zillow.com'],
  urlPatterns: ['*://*.zillow.com/*'],
  pageMatchers: [
    { pathPattern: '^/homes/', pageType: 'search-result', description: 'Zillow home search' },
    { pathPattern: '/homedetails/', pageType: 'detail', description: 'Property detail page' },
    { pathPattern: '^/[a-z-]+-[a-z]{2}/', pageType: 'listing', description: 'City real estate listings' }
  ],
  containerSelector: '#grid-search-results, ul.photo-cards',
  rowSelectors: [
    'ul.photo-cards > li article[data-test="property-card"]',
    'article[data-test="property-card"]',
    'li.ListItem-c11n-8-100-1__sc-13rwu5a-0'
  ],
  layeredFields: [
    {
      key: 'price',
      name: 'Price',
      dataType: 'currency',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span[data-test="property-card-price"]', '.list-card-price'],
      semanticSelectors: ['[itemprop="price"]'],
      structuredDataPaths: ['offers.price'],
      universalPattern: 'price',
      normalizer: 'currency'
    },
    {
      key: 'address',
      name: 'Address',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['address[data-test="property-card-addr"]', 'address', '.list-card-addr'],
      semanticSelectors: ['address', '[itemprop="address"]'],
      structuredDataPaths: ['name', 'address.streetAddress'],
      universalPattern: 'address',
      normalizer: 'whitespace'
    },
    {
      key: 'beds',
      name: 'Beds',
      dataType: 'number',
      attribute: 'text',
      required: false,
      candidateSelectors: ['ul[data-testid="property-card-details"] li:nth-child(1) b', 'ul.StyledPropertyCardHomeDetailsList li:nth-child(1)'],
      semanticSelectors: [],
      structuredDataPaths: ['numberOfBedrooms'],
      universalPattern: 'text',
      normalizer: 'number'
    },
    {
      key: 'baths',
      name: 'Baths',
      dataType: 'number',
      attribute: 'text',
      required: false,
      candidateSelectors: ['ul[data-testid="property-card-details"] li:nth-child(2) b', 'ul.StyledPropertyCardHomeDetailsList li:nth-child(2)'],
      semanticSelectors: [],
      structuredDataPaths: ['numberOfBathroomsTotal'],
      universalPattern: 'text',
      normalizer: 'number'
    },
    {
      key: 'sqft',
      name: 'SqFt',
      dataType: 'number',
      attribute: 'text',
      required: false,
      candidateSelectors: ['ul[data-testid="property-card-details"] li:nth-child(3) b', 'ul.StyledPropertyCardHomeDetailsList li:nth-child(3)'],
      semanticSelectors: [],
      structuredDataPaths: ['floorSize.value'],
      universalPattern: 'text',
      normalizer: 'number'
    },
    {
      key: 'status',
      name: 'Status',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['div[data-test="property-card-status"]', '.list-card-type'],
      semanticSelectors: [],
      structuredDataPaths: [],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'listing_url',
      name: 'Listing URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['a[data-test="property-card-link"]', 'a[href*="/homedetails/"]'],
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
      candidateSelectors: ['img[src*="zillowstatic"]', 'img'],
      semanticSelectors: ['img[src]'],
      structuredDataPaths: ['image'],
      universalPattern: 'image',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'next-button',
    selector: 'a[rel="next"], a[title="Next page"]',
    maxPages: 10,
    delayMs: 1000,
    stopOnDuplicateBatch: true,
    confidence: 88
  },
  deduplicateKeys: ['listing_url', 'address'],
  requiredFields: ['address', 'listing_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: true,
    rateLimitGuidance: 'Keep delay >= 1000ms; Zillow enforces PerimeterX verification on rapid paging.',
    policyNotes: 'Stops immediately on CAPTCHA / Press-and-Hold challenge without bypass.',
    knownLimitations: ['Map viewport virtualizes cards; scroll result list before clicking Next.']
  },
  tags: ['zillow', 'realestate', 'homes', 'listings']
});

export const realtorWorkflow: PlatformWorkflowDefinition = makeRealEstateWorkflow({
  id: 'realtor',
  name: 'Realtor.com Property Search',
  description: 'Extracts property prices, addresses, beds, baths, square footage, broker info, and listing URLs from Realtor.com.',
  domains: ['realtor.com'],
  urlPatterns: ['*://*.realtor.com/*'],
  pageMatchers: [
    { pathPattern: '^/realestateandhomes-search/', pageType: 'search-result', description: 'Realtor.com search results' },
    { pathPattern: '^/realestateandhomes-detail/', pageType: 'detail', description: 'Property detail page' }
  ],
  containerSelector: '[data-testid="property-list-container"], section.PropertiesList',
  rowSelectors: ['div[data-testid="property-card"]', 'li[data-testid="result-card"]'],
  layeredFields: [
    {
      key: 'price',
      name: 'Price',
      dataType: 'currency',
      attribute: 'text',
      required: false,
      candidateSelectors: ['div[data-testid="card-price"]', '[data-label="pc-price"]'],
      semanticSelectors: ['[itemprop="price"]'],
      structuredDataPaths: ['offers.price'],
      universalPattern: 'price',
      normalizer: 'currency'
    },
    {
      key: 'address',
      name: 'Address',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['div[data-testid="card-address-1"]', '[data-testid="card-address"]'],
      semanticSelectors: ['address', '[itemprop="streetAddress"]'],
      structuredDataPaths: ['address.streetAddress'],
      universalPattern: 'address',
      normalizer: 'whitespace'
    },
    {
      key: 'city_state_zip',
      name: 'City / State / ZIP',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['div[data-testid="card-address-2"]'],
      semanticSelectors: ['[itemprop="addressLocality"]'],
      structuredDataPaths: ['address.addressLocality'],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'beds',
      name: 'Beds',
      dataType: 'number',
      attribute: 'text',
      required: false,
      candidateSelectors: ['li[data-testid="property-meta-beds"] span[data-testid="meta-value"]'],
      semanticSelectors: [],
      structuredDataPaths: ['numberOfBedrooms'],
      universalPattern: 'text',
      normalizer: 'number'
    },
    {
      key: 'baths',
      name: 'Baths',
      dataType: 'number',
      attribute: 'text',
      required: false,
      candidateSelectors: ['li[data-testid="property-meta-baths"] span[data-testid="meta-value"]'],
      semanticSelectors: [],
      structuredDataPaths: ['numberOfBathroomsTotal'],
      universalPattern: 'text',
      normalizer: 'number'
    },
    {
      key: 'sqft',
      name: 'SqFt',
      dataType: 'number',
      attribute: 'text',
      required: false,
      candidateSelectors: ['li[data-testid="property-meta-sqft"] span[data-testid="meta-value"]'],
      semanticSelectors: [],
      structuredDataPaths: ['floorSize.value'],
      universalPattern: 'text',
      normalizer: 'number'
    },
    {
      key: 'listing_url',
      name: 'Listing URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['a[data-testid="card-link"]', 'a[href*="/realestateandhomes-detail/"]'],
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
      candidateSelectors: ['img[data-testid="picture-img"]', 'img'],
      semanticSelectors: ['img[src]'],
      structuredDataPaths: ['image'],
      universalPattern: 'image',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'next-button',
    selector: 'a[aria-label="Go to next page"], a[rel="next"]',
    maxPages: 10,
    delayMs: 900,
    stopOnDuplicateBatch: true,
    confidence: 89
  },
  deduplicateKeys: ['listing_url', 'address'],
  requiredFields: ['address', 'listing_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: true,
    rateLimitGuidance: 'Wait >= 900ms between page clicks.',
    policyNotes: 'Operates on public search cards; respects anti-bot gates.',
    knownLimitations: ['Pending/contingent status badges vary by regional MLS feed.']
  },
  tags: ['realtor', 'realestate', 'mls', 'homes']
});

export const REALESTATE_WORKFLOWS: PlatformWorkflowDefinition[] = [
  zillowWorkflow,
  realtorWorkflow
];
