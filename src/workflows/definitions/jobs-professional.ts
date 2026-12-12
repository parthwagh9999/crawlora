import {
  buildDefaultWorkflowSteps,
  buildWorkflowConfig,
  type LayeredFieldSpec,
  type PlatformWorkflowDefinition
} from '../base-workflow';

const VERSION_TS = 1735689600000;

function makeJobsWorkflow(params: {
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
    category: 'jobs',
    platformGroup: 'Jobs & Professional',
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
    icon: 'Briefcase',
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

export const indeedWorkflow: PlatformWorkflowDefinition = makeJobsWorkflow({
  id: 'indeed',
  name: 'Indeed Job Search Feed',
  description: 'Extracts job titles, company names, locations, salary estimates, snippets, job keys, and posting URLs from Indeed.',
  builtInTemplateId: 'wf-job-board-feed',
  domains: ['indeed.com', 'uk.indeed.com', 'ca.indeed.com', 'in.indeed.com'],
  urlPatterns: ['*://*.indeed.*/*'],
  pageMatchers: [
    { pathPattern: '^/jobs', pageType: 'search-result', description: 'Indeed job search results' },
    { pathPattern: '^/cmp/', pageType: 'directory', description: 'Company profile & jobs' },
    { pathPattern: '^/viewjob', pageType: 'detail', description: 'Job detail page' }
  ],
  containerSelector: '#mosaic-provider-jobcards, ul.jobsearch-ResultsList',
  rowSelectors: ['div.job_seen_beacon', 'li.css-5lfssm', 'td.resultContent'],
  layeredFields: [
    {
      key: 'job_title',
      name: 'Job Title',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['h2.jobTitle span[title]', 'h2.jobTitle a span', 'a.jcs-JobTitle span'],
      semanticSelectors: ['h2', 'h3', '[itemprop="title"]'],
      structuredDataPaths: ['title'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'company',
      name: 'Company',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span[data-testid="company-name"]', 'span.companyName'],
      semanticSelectors: ['[itemprop="hiringOrganization"]'],
      structuredDataPaths: ['hiringOrganization.name'],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'location',
      name: 'Location',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['div[data-testid="text-location"]', 'div.companyLocation'],
      semanticSelectors: ['[itemprop="jobLocation"]'],
      structuredDataPaths: ['jobLocation.address.addressLocality'],
      universalPattern: 'address',
      normalizer: 'whitespace'
    },
    {
      key: 'salary',
      name: 'Salary',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['div.salary-snippet-container', 'div[data-testid="attribute_snippet_testid"]'],
      semanticSelectors: ['[itemprop="baseSalary"]'],
      structuredDataPaths: ['baseSalary.value'],
      universalPattern: 'price',
      normalizer: 'whitespace'
    },
    {
      key: 'snippet',
      name: 'Summary',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['div.job-snippet', 'ul[style] li'],
      semanticSelectors: ['p', '[itemprop="description"]'],
      structuredDataPaths: ['description'],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'job_url',
      name: 'Job URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['a.jcs-JobTitle', 'h2.jobTitle a'],
      semanticSelectors: ['a[href]'],
      structuredDataPaths: ['url'],
      universalPattern: 'url',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'next-button',
    selector: 'a[data-testid="pagination-page-next"], a[aria-label="Next Page"]',
    maxPages: 12,
    delayMs: 900,
    stopOnDuplicateBatch: true,
    confidence: 92
  },
  deduplicateKeys: ['job_url', 'job_title'],
  requiredFields: ['job_title', 'job_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: true,
    rateLimitGuidance: 'Keep delay >= 900ms; Cloudflare check may trigger on rapid paging.',
    policyNotes: 'Stops cleanly on Cloudflare human verification without attempting bypass.',
    knownLimitations: ['Estimated salaries are omitted by employers on some postings.']
  },
  tags: ['indeed', 'jobs', 'careers', 'salaries']
});

export const linkedinWorkflow: PlatformWorkflowDefinition = makeJobsWorkflow({
  id: 'linkedin',
  name: 'LinkedIn Jobs & Directory Feed',
  description: 'Extracts job or company card titles, subtitles, locations, posted timestamps, and URLs within the user\'s active browser session.',
  builtInTemplateId: 'wf-social-profiles',
  domains: ['linkedin.com'],
  urlPatterns: ['*://*.linkedin.com/jobs*', '*://*.linkedin.com/search*', '*://*.linkedin.com/company*'],
  pageMatchers: [
    { pathPattern: '^/jobs/', pageType: 'search-result', description: 'LinkedIn job search feed' },
    { pathPattern: '^/search/', pageType: 'directory', description: 'LinkedIn directory search' },
    { pathPattern: '^/(in|company|jobs/view)/', pageType: 'detail', description: 'Profile, company, or job detail' }
  ],
  containerSelector: 'ul.jobs-search__results-list, ul.scaffold-layout__list-container, main',
  rowSelectors: [
    'ul.jobs-search__results-list > li',
    'li.jobs-search-results__list-item',
    'li.reusable-search__result-container'
  ],
  layeredFields: [
    {
      key: 'title',
      name: 'Title',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['h3.base-search-card__title', 'a.job-card-list__title', '.entity-result__title-text a'],
      semanticSelectors: ['h3', 'h2', '[role="heading"]'],
      structuredDataPaths: ['title', 'name'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'company_or_subtitle',
      name: 'Company / Subtitle',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['h4.base-search-card__subtitle', '.job-card-container__primary-description', '.entity-result__primary-subtitle'],
      semanticSelectors: ['h4'],
      structuredDataPaths: ['hiringOrganization.name'],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'location',
      name: 'Location',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span.job-search-card__location', '.job-card-container__metadata-item', '.entity-result__secondary-subtitle'],
      semanticSelectors: ['.location'],
      structuredDataPaths: ['jobLocation.address.addressLocality'],
      universalPattern: 'address',
      normalizer: 'whitespace'
    },
    {
      key: 'posted_date',
      name: 'Posted Date',
      dataType: 'date',
      attribute: 'text',
      required: false,
      candidateSelectors: ['time.job-search-card__listdate', 'time[datetime]'],
      semanticSelectors: ['time'],
      structuredDataPaths: ['datePosted'],
      universalPattern: 'date',
      normalizer: 'date'
    },
    {
      key: 'profile_or_job_url',
      name: 'URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['a.base-card__full-link', 'a.job-card-list__title', '.entity-result__title-text a'],
      semanticSelectors: ['a[href]'],
      structuredDataPaths: ['url'],
      universalPattern: 'url',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'infinite-scroll',
    scrollContainerSelector: '.jobs-search-results-list',
    selector: 'button.infinite-scroller__show-more-button, button[aria-label="Next"]',
    maxPages: 10,
    delayMs: 1100,
    scrollStepPx: 450,
    stopOnDuplicateBatch: true,
    confidence: 84
  },
  deduplicateKeys: ['profile_or_job_url', 'title'],
  requiredFields: ['title', 'profile_or_job_url'],
  compatibility: {
    requiresLogin: true,
    dynamicSpa: true,
    rateLimitGuidance: 'Keep delay >= 1100ms and modest page limits to respect platform session limits.',
    policyNotes: 'Strict authwall compliance: halts immediately on /authwall or sign-in prompts without attempting any bypass.',
    knownLimitations: ['Public job search works unauthenticated; member directory searches require an active user login.']
  },
  tags: ['linkedin', 'jobs', 'professional', 'directory']
});

export const glassdoorWorkflow: PlatformWorkflowDefinition = makeJobsWorkflow({
  id: 'glassdoor',
  name: 'Glassdoor Jobs & Company Salaries',
  description: 'Extracts job titles, employer names, company ratings, locations, salary estimates, and listing URLs from Glassdoor.',
  builtInTemplateId: 'wf-job-board-feed',
  domains: ['glassdoor.com', 'glassdoor.co.uk', 'glassdoor.ca'],
  urlPatterns: ['*://*.glassdoor.*/*'],
  pageMatchers: [
    { pathPattern: '^/Job/', pageType: 'search-result', description: 'Glassdoor job listings' },
    { pathPattern: '^/Reviews/', pageType: 'directory', description: 'Company reviews directory' },
    { pathPattern: '^/job-listing/', pageType: 'detail', description: 'Job detail page' }
  ],
  containerSelector: 'ul[aria-label="Jobs List"], ul.JobsList_jobsList__lqjTr',
  rowSelectors: ['li[data-test="jobListing"]', 'li.JobsList_jobListItem__wjTHv'],
  layeredFields: [
    {
      key: 'title',
      name: 'Job Title',
      dataType: 'text',
      attribute: 'text',
      required: true,
      candidateSelectors: ['a[data-test="job-title"]', '[class*="JobCard_jobTitle"]'],
      semanticSelectors: ['h3', 'h2', 'a[href*="/job-listing/"]'],
      structuredDataPaths: ['title'],
      universalPattern: 'title',
      normalizer: 'whitespace'
    },
    {
      key: 'company',
      name: 'Company',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span[class*="EmployerProfile_compactEmployerName"]', '[data-test="employer-short-name"]'],
      semanticSelectors: ['[itemprop="hiringOrganization"]'],
      structuredDataPaths: ['hiringOrganization.name'],
      universalPattern: 'text',
      normalizer: 'whitespace'
    },
    {
      key: 'rating',
      name: 'Company Rating',
      dataType: 'rating',
      attribute: 'text',
      required: false,
      candidateSelectors: ['span[class*="rating-single-star"]', '[data-test="rating"]'],
      semanticSelectors: ['[itemprop="ratingValue"]'],
      structuredDataPaths: ['aggregateRating.ratingValue'],
      universalPattern: 'rating',
      normalizer: 'rating'
    },
    {
      key: 'location',
      name: 'Location',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['div[data-test="emp-location"]', '[class*="JobCard_location"]'],
      semanticSelectors: ['.location'],
      structuredDataPaths: ['jobLocation.address.addressLocality'],
      universalPattern: 'address',
      normalizer: 'whitespace'
    },
    {
      key: 'salary_estimate',
      name: 'Salary Estimate',
      dataType: 'text',
      attribute: 'text',
      required: false,
      candidateSelectors: ['div[data-test="detailSalary"]', '[class*="JobCard_salaryEstimate"]'],
      semanticSelectors: [],
      structuredDataPaths: ['baseSalary.value'],
      universalPattern: 'price',
      normalizer: 'whitespace'
    },
    {
      key: 'listing_url',
      name: 'Listing URL',
      dataType: 'url',
      attribute: 'href',
      required: true,
      candidateSelectors: ['a[data-test="job-title"]', 'a[href*="/job-listing/"]'],
      semanticSelectors: ['a[href]'],
      structuredDataPaths: ['url'],
      universalPattern: 'url',
      normalizer: 'url'
    }
  ],
  pagination: {
    mode: 'load-more',
    selector: 'button[data-test="load-more"], button[data-test="pagination-next"]',
    maxPages: 10,
    delayMs: 900,
    stopOnDuplicateBatch: true,
    confidence: 86
  },
  deduplicateKeys: ['listing_url', 'title'],
  requiredFields: ['title', 'listing_url'],
  compatibility: {
    requiresLogin: false,
    dynamicSpa: true,
    rateLimitGuidance: 'Delay >= 900ms; Glassdoor may prompt sign-in after viewing several pages.',
    policyNotes: 'Stops cleanly if a blocking sign-in modal ("Sign in to continue") overlays the feed.',
    knownLimitations: ['Unauthenticated sessions may hit a soft gate after 1-2 Load More clicks.']
  },
  tags: ['glassdoor', 'jobs', 'salaries', 'reviews']
});

export const JOBS_PROFESSIONAL_WORKFLOWS: PlatformWorkflowDefinition[] = [
  indeedWorkflow,
  linkedinWorkflow,
  glassdoorWorkflow
];
