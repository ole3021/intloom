import type { WorkflowDefinition } from "@intloom/loom-sdk/framework";
export function visitSteps(
  workflow: WorkflowDefinition,
  visit: (exec: unknown, name: string) => void,
) {
  for (const step of workflow.steps) visit(step.exec, step.name);
}
