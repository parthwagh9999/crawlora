import type { PlatformWorkflowDefinition } from '../base-workflow';
import { ECOMMERCE_WORKFLOWS } from './ecommerce';
import { JOBS_PROFESSIONAL_WORKFLOWS } from './jobs-professional';
import { LOCAL_TRAVEL_WORKFLOWS } from './local-travel';
import { REALESTATE_WORKFLOWS } from './realestate';
import { TECH_MEDIA_WORKFLOWS } from './tech-media';

export {
  ECOMMERCE_WORKFLOWS,
  amazonWorkflow,
  ebayWorkflow,
  walmartWorkflow,
  etsyWorkflow,
  aliexpressWorkflow,
  bestbuyWorkflow,
  targetWorkflow
} from './ecommerce';

export {
  LOCAL_TRAVEL_WORKFLOWS,
  yelpWorkflow,
  googleMapsWorkflow,
  tripadvisorWorkflow,
  bookingWorkflow,
  airbnbWorkflow
} from './local-travel';

export {
  REALESTATE_WORKFLOWS,
  zillowWorkflow,
  realtorWorkflow
} from './realestate';

export {
  JOBS_PROFESSIONAL_WORKFLOWS,
  indeedWorkflow,
  linkedinWorkflow,
  glassdoorWorkflow
} from './jobs-professional';

export {
  TECH_MEDIA_WORKFLOWS,
  productHuntWorkflow,
  crunchbaseWorkflow,
  youtubeWorkflow
} from './tech-media';

/**
 * Complete list of all 20 built-in Website Platform Workflows.
 */
export const ALL_PLATFORM_WORKFLOWS: PlatformWorkflowDefinition[] = [
  ...ECOMMERCE_WORKFLOWS,
  ...LOCAL_TRAVEL_WORKFLOWS,
  ...REALESTATE_WORKFLOWS,
  ...JOBS_PROFESSIONAL_WORKFLOWS,
  ...TECH_MEDIA_WORKFLOWS
];
