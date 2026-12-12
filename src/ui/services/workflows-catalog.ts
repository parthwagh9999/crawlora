import type { WorkflowDefinition } from '@/types';
import {
  getBuiltInWorkflows,
  matchBuiltInWorkflows,
  type PlatformGroup,
  type PlatformWorkflowDefinition
} from '@/workflows';

export const BUILT_IN_WORKFLOWS_CATALOG: PlatformWorkflowDefinition[] = getBuiltInWorkflows();

export const WORKFLOW_PLATFORM_GROUPS: PlatformGroup[] = [
  'E-Commerce',
  'Local & Travel',
  'Real Estate',
  'Jobs & Professional',
  'Tech & Media'
];

export function matchWorkflowsForUrl(
  url: string,
  allWorkflows: WorkflowDefinition[]
): WorkflowDefinition[] {
  if (!url) return [];
  const builtInMatches = matchBuiltInWorkflows(url).map((m) => m.workflow as WorkflowDefinition);
  const lower = url.toLowerCase();
  const customMatches = allWorkflows.filter(
    (wf) =>
      !wf.isBuiltIn &&
      wf.urlPatterns.some((pat) => {
        if (pat === '*') return false;
        const escaped = pat
          .toLowerCase()
          .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
          .replace(/\*/g, '.*');
        try {
          return new RegExp(escaped).test(lower);
        } catch {
          return false;
        }
      })
  );
  return [...customMatches, ...builtInMatches];
}
