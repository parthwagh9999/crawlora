import {
  buildDefaultWorkflowSteps,
  buildWorkflowConfig,
  type LayeredFieldSpec,
  type PlatformWorkflowDefinition
} from '../base-workflow';

const VERSION_TS = 1735689600000;

function makeTechMediaWorkflow(params: {
  id: string;
  name: string;
  description: string;
  category: PlatformWorkflowDefinition['category'];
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
    category: params.category,
    platformGroup: 'Tech & Media',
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
    icon: 'Globe',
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

export const productHuntWorkflow: PlatformWorkflowDefinition = makeTechMediaWorkflow({
  id: 'producthunt',
  name: 'Product Hunt Launch Feed',
  description: 'Extracts launched product names, taglines, upvote counts, comment counts, topics, and product URLs from Product Hunt.',
  category: 'content',
  builtInTemplateId: 'wf-infinite-scroll-feed',
  domains: ['producthunt.com'],
  urlPatterns: ['*://*.producthunt.com/*'],
  pageMatchers: [
    { pathPattern: '^/leaderboard|^/$', pageType: 'listing', description: 'Daily/monthly product leaderboard' },
    { pathPattern: '^/search', pageType: 'search-result', description: 'Product Hunt search results' },
    { pathPattern: '^/posts/', pageType: 'detail', description: 'Product launch detail page' }
  ],
  containerSelector: 'main [data-test="homepage-section-0"], main',
  rowSelectors: ['section[data-test^="post-item"]', 'div[data-test^="post-item"]', 'main a[href^="/posts/"]'],
  layeredFields: [
    {
      key: 'product_name',
      name: 'Product Name',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['a[data-test="post-name"]', 'strong', 'h3'],
      semanticSelectors: ['h3', 'h2', '[role="heading"]'],
      structuredDataPaths: ['name'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'tagline',
      name: 'Tagline',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['a[data-test="post-tagline"]', 'p'],
      semanticSelectors: ['p'],
      structuredDataPaths: ['description'],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'upvotes',
      name: 'Upvotes',
      dataType: 'number',
      attribute: 'text',
      required: false,
      candidateSelectors: ['button[data-test="vote-button"]', '[data-test="vote-count"]'],
      semanticSelectors: ['button'],
      structuredDataPaths: ['interactionStatistic.userInteractionCount'],
      universalPattern: 'review-count',
      normalizer: 'number'
    },
    {
      key: 'topics',
      name: 'Topics',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['a[href^="/topics/"]'],
      semanticSelectors: ['.topics'],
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
      candidateSelectors: ['a[data-test="post-name"]', 'a[href^="/posts/"]'],
      semanticSelectors: ['a[href]'],
      structuredDataPaths: ['url'],
      universalPattern: 'url',
      normalizer: 'url'
    },
    {
      key: 'thumbnail_url',
      name: 'Thumbnail URL',
      dataType: 'image',
      attribute: 'src',
      required: false,
      candidateSelectors: ['img[data-test="post-thumbnail"]', 'img'],
      semanticSelectors: ['img[src]'],
      structuredDataPaths: ['image'],
      universalPattern: 'image',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'load-more',
    selector: 'button[data-test="load-more"], button:has-text("See more")',
    maxPages: 10,
    delayMs: 700,
    stopOnDuplicateBatch: true,
    confidence: 86
  },
  deduplicateKeys: ['product_url', 'product_name'],
  requiredFields: ['product_name', 'product_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: true,
    rateLimitGuidance: 'Delay >= 700ms between Load More / scroll batches.',
    policyNotes: 'Extracts public leaderboard & topic pages cleanly.',
    knownLimitations: ['Comment counts may require expanding individual launch pages.']
  },
  tags: ['producthunt', 'startups', 'launches', 'tech']
});

export const crunchbaseWorkflow: PlatformWorkflowDefinition = makeTechMediaWorkflow({
  id: 'crunchbase',
  name: 'Crunchbase Organization Directory',
  description: 'Extracts company names, categories, locations, funding totals, employee ranges, and profile URLs from Crunchbase tables/lists.',
  category: 'leads',
  builtInTemplateId: 'wf-contact-leads',
  domains: ['crunchbase.com'],
  urlPatterns: ['*://*.crunchbase.com/*'],
  pageMatchers: [
    { pathPattern: '^/(discover|search)/', pageType: 'directory', description: 'Crunchbase organization directory' },
    { pathPattern: '^/organization/', pageType: 'detail', description: 'Organization profile page' }
  ],
  containerSelector: 'grid-body, table, main',
  rowSelectors: ['grid-row', 'table tbody tr', 'div.component--results-row'],
  layeredFields: [
    {
      key: 'organization_name',
      name: 'Organization Name',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['a[href*="/organization/"]', 'identifier-formatter a', 'td:first-child a'],
      semanticSelectors: ['a[href*="/organization/"]', 'h2', 'h3'],
      structuredDataPaths: ['name'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'category',
      name: 'Categories',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['grid-cell:nth-child(3)', 'td:nth-child(3)'],
      semanticSelectors: [],
      structuredDataPaths: ['industry'],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'location',
      name: 'Headquarters',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['grid-cell:nth-child(4)', 'td:nth-child(4)', 'a[href*="/location/"]'],
      semanticSelectors: ['address'],
      structuredDataPaths: ['address.addressLocality'],
      universalPattern: 'address',
      normalizer: 'whitespace'
    },
    {
      key: 'funding_total',
      name: 'Total Funding',
      dataType: 'currency',
      attribute: 'text',
      required: false,
      candidateSelectors: ['field-formatter[data-column-id="funding_total"]', 'grid-cell[data-column-id="funding_total"]'],
      semanticSelectors: [],
      structuredDataPaths: [],
      universalPattern: 'price',
      normalizer: 'currency'
    },
    {
      key: 'description',
      name: 'Description',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span.component--field-formatter', 'td:nth-child(5)'],
      semanticSelectors: ['p'],
      structuredDataPaths: ['description'],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'profile_url',
      name: 'Profile URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['a[href*="/organization/"]'],
      semanticSelectors: ['a[href]'],
      structuredDataPaths: ['url'],
      universalPattern: 'url',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'next-button',
    selector: 'a[aria-label="Next"], button[aria-label="Next"]',
    maxPages: 10,
    delayMs: 1000,
    stopOnDuplicateBatch: true,
    confidence: 84
  },
  deduplicateKeys: ['profile_url', 'organization_name'],
  requiredFields: ['organization_name', 'profile_url'],
  compatibility: {
    requiresLogin: true,
    dynamicSpa: true,
    rateLimitGuidance: 'Wait >= 1000ms between pages.',
    policyNotes: 'Respects subscription paywalls and Cloudflare checks; never attempts paywall bypass.',
    knownLimitations: ['Full search rows beyond page 1 require an authenticated Crunchbase account.']
  },
  tags: ['crunchbase', 'startups', 'funding', 'b2b', 'leads']
});

export const youtubeWorkflow: PlatformWorkflowDefinition = makeTechMediaWorkflow({
  id: 'youtube',
  name: 'YouTube Video & Channel Feed',
  description: 'Extracts video titles, channel names, view counts, published dates, durations, thumbnails, and video URLs from YouTube feeds.',
  category: 'media',
  builtInTemplateId: 'wf-infinite-scroll-feed',
  domains: ['youtube.com', 'm.youtube.com'],
  urlPatterns: ['*://*.youtube.com/*'],
  pageMatchers: [
    { pathPattern: '^/results', pageType: 'search-result', description: 'YouTube search results' },
    { pathPattern: '^/@.*/videos|^/channel/.*/videos|^/playlist', pageType: 'listing', description: 'Channel videos or playlist' },
    { pathPattern: '^/watch', pageType: 'detail', description: 'Video watch page' }
  ],
  containerSelector: 'ytd-section-list-renderer, ytd-rich-grid-renderer, #contents',
  rowSelectors: ['ytd-video-renderer', 'ytd-rich-item-renderer', 'ytd-playlist-video-renderer'],
  layeredFields: [
    {
      key: 'video_title',
      name: 'Video Title',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['a#video-title', 'h3 a#video-title-link', '#video-title'],
      semanticSelectors: ['h3', 'a[title]'],
      structuredDataPaths: ['name'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'channel_name',
      name: 'Channel Name',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['ytd-channel-name a', '#channel-info a', '#text.ytd-channel-name'],
      semanticSelectors: ['[itemprop="author"]'],
      structuredDataPaths: ['author.name'],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'views',
      name: 'Views',
      dataType: 'number',
      attribute: 'text',
      required: false,
      candidateSelectors: ['#metadata-line span:first-of-type', 'span.inline-metadata-item:first-of-type'],
      semanticSelectors: [],
      structuredDataPaths: ['interactionCount'],
      universalPattern: 'review-count',
      normalizer: 'number'
    },
    {
      key: 'published_time',
      name: 'Published',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['#metadata-line span:nth-of-type(2)', 'span.inline-metadata-item:nth-of-type(2)'],
      semanticSelectors: ['time'],
      structuredDataPaths: ['uploadDate'],
      universalPattern: 'date',
      normalizer: 'whitespace'
    },
    {
      key: 'duration',
      name: 'Duration',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span.ytd-thumbnail-overlay-time-status-renderer', 'badge-shape .badge-shape-wiz__text'],
      semanticSelectors: [],
      structuredDataPaths: ['duration'],
      universalPattern: 'text',
      normalizer: 'trim'
    },
    {
      key: 'video_url',
      name: 'Video URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['a#video-title', 'a#video-title-link', 'a#thumbnail'],
      semanticSelectors: ['a[href*="/watch"]'],
      structuredDataPaths: ['url'],
      universalPattern: 'url',
      normalizer: 'url'
    },
    {
      key: 'thumbnail_url',
      name: 'Thumbnail URL',
      dataType: 'image',
      attribute: 'src',
      required: false,
      candidateSelectors: ['ytd-thumbnail img', 'img.yt-core-image'],
      semanticSelectors: ['img[src]'],
      structuredDataPaths: ['thumbnailUrl'],
      universalPattern: 'image',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'infinite-scroll',
    maxPages: 12,
    delayMs: 750,
    scrollStepPx: 640,
    stopOnDuplicateBatch: true,
    confidence: 92
  },
  deduplicateKeys: ['video_url', 'video_title'],
  requiredFields: ['video_title', 'video_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: true,
    rateLimitGuidance: 'Uses window infinite-scroll with MutationObserver quiet-window stabilization.',
    policyNotes: 'Reads rendered Polymer DOM elements; skips YouTube Shorts shelf wrappers automatically.',
    knownLimitations: ['View counts like "1.4M views" normalize to numeric integers (e.g. 1400000).']
  },
  tags: ['youtube', 'video', 'channels', 'media', 'infinite-scroll']
});

export const TECH_MEDIA_WORKFLOWS: PlatformWorkflowDefinition[] = [
  productHuntWorkflow,
  crunchbaseWorkflow,
  youtubeWorkflow
];
