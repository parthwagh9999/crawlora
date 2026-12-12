import type { BuiltInWorkflowId, WorkflowCategory } from '@/types';
import {
  matchWorkflowForPage,
  type PlatformGroup,
  type PlatformWorkflowDefinition,
  type WorkflowMatchResult
} from './base-workflow';
import { ALL_PLATFORM_WORKFLOWS } from './definitions';

export const PLATFORM_WORKFLOWS: readonly PlatformWorkflowDefinition[] = ALL_PLATFORM_WORKFLOWS;

export const PLATFORM_WORKFLOW_MAP: ReadonlyMap<string, PlatformWorkflowDefinition> = new Map(
  ALL_PLATFORM_WORKFLOWS.map((wf) => [wf.id, wf])
);

/**
 * Maps every BuiltInWorkflowId contract value to its primary representative platform workflow.
 */
export const BUILT_IN_TEMPLATE_MAP: Readonly<Record<BuiltInWorkflowId, string>> = {
  'wf-ecommerce-catalog': 'amazon',
  'wf-product-reviews': 'amazon',
  'wf-price-comparison': 'ebay',
  'wf-business-directory': 'yelp',
  'wf-restaurant-listings': 'tripadvisor',
  'wf-job-board-feed': 'indeed',
  'wf-real-estate-listings': 'zillow',
  'wf-html-data-table': 'crunchbase',
  'wf-multi-page-list': 'walmart',
  'wf-infinite-scroll-feed': 'youtube',
  'wf-jsonld-structured': 'bestbuy',
  'wf-contact-leads': 'crunchbase',
  'wf-news-articles': 'producthunt',
  'wf-forum-threads': 'producthunt',
  'wf-financial-table': 'crunchbase',
  'wf-academic-citations': 'google_maps',
  'wf-event-calendar': 'airbnb',
  'wf-image-gallery': 'etsy',
  'wf-faq-accordion': 'booking',
  'wf-social-profiles': 'linkedin'
};

export interface RankedWorkflowMatch {
  workflow: PlatformWorkflowDefinition;
  match: WorkflowMatchResult;
}

/**
 * Returns all 20 built-in platform workflow definitions.
 */
export function getBuiltInWorkflows(): PlatformWorkflowDefinition[] {
  return [...PLATFORM_WORKFLOWS];
}

/**
 * Resolves a built-in workflow by platform ID (e.g. "amazon") or BuiltInWorkflowId template alias.
 */
export function getBuiltInWorkflowById(id: string): PlatformWorkflowDefinition | undefined {
  const direct = PLATFORM_WORKFLOW_MAP.get(id);
  if (direct) return direct;
  const mappedId = (BUILT_IN_TEMPLATE_MAP as Record<string, string | undefined>)[id];
  return mappedId ? PLATFORM_WORKFLOW_MAP.get(mappedId) : undefined;
}

/**
 * Lists built-in workflows matching a WorkflowCategory.
 */
export function getWorkflowsByCategory(category: WorkflowCategory): PlatformWorkflowDefinition[] {
  return PLATFORM_WORKFLOWS.filter((wf) => wf.category === category);
}

/**
 * Lists built-in workflows belonging to one of the 5 platform display groups.
 */
export function getWorkflowsByGroup(group: PlatformGroup): PlatformWorkflowDefinition[] {
  return PLATFORM_WORKFLOWS.filter((wf) => wf.platformGroup === group);
}

/**
 * Returns all 5 platform groups with their workflows.
 */
export function getGroupedBuiltInWorkflows(): Record<PlatformGroup, PlatformWorkflowDefinition[]> {
  return {
    'E-Commerce': getWorkflowsByGroup('E-Commerce'),
    'Local & Travel': getWorkflowsByGroup('Local & Travel'),
    'Real Estate': getWorkflowsByGroup('Real Estate'),
    'Jobs & Professional': getWorkflowsByGroup('Jobs & Professional'),
    'Tech & Media': getWorkflowsByGroup('Tech & Media')
  };
}

/**
 * Matches and ranks built-in platform workflows against a URL and optional Document DOM.
 */
export function matchBuiltInWorkflows(url: string, doc?: Document): RankedWorkflowMatch[] {
  const matches: RankedWorkflowMatch[] = [];
  for (const wf of PLATFORM_WORKFLOWS) {
    const match = matchWorkflowForPage(wf, url, doc);
    if (match.matched) {
      matches.push({ workflow: wf, match });
    }
  }
  matches.sort((a, b) => b.match.score - a.match.score);
  return matches;
}
