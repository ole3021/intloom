import {
  type CompiledAgent,
  type CompiledEntry,
  formatStepPath,
  walkWorkflow,
} from "@intloom/loom-sdk/framework";
import { LoomError } from "../errors.ts";
import type { EffortPlanEntry, RunEffort } from "../protocol/effort.ts";
import type { EffectiveModels } from "../protocol/settings.ts";
import type { ExecutionModels, ResolvedModel } from "../settings.ts";
import { effortChoices } from "../providers/catalog.ts";

export interface ExecutionPlan {
  models: ExecutionModels;
  effortPlan: EffortPlanEntry[];
}

export function planEffort(
  definition: CompiledEntry["definition"],
  models: ExecutionModels,
  bindings: EffectiveModels,
  request?: RunEffort,
): EffortPlanEntry[] {
  const positions: (CompiledAgent & { step?: string })[] = [];
  if (definition.entryAgent) positions.push(definition.entryAgent);
  for (const { node, path } of walkWorkflow(definition.steps ?? [])) {
    if (node.kind === "agent")
      positions.push({ ...node.agent, step: formatStepPath(path, "static") });
  }
  if (request && !positions.length)
    throw new LoomError("validation", "Reasoning effort requires an Agent");
  for (const name of Object.keys(request?.steps ?? {})) {
    if (!positions.some((p) => p.step === name))
      throw new LoomError("validation", `Unknown Agent Step: ${name}`, {
        details: {
          steps: positions.flatMap((p) => (p.step ? [p.step] : [])),
        },
      });
  }
  return positions.map(({ step, modelPurpose, suggestion }) => {
    const model = models[modelPurpose];
    const binding = bindings[modelPurpose];
    const saved =
      binding && "model" in binding.model
        ? binding.model.options?.reasoningEffort
        : undefined;
    const local =
      step && request?.steps && Object.hasOwn(request.steps, step)
        ? request.steps[step]
        : undefined;
    const choice = local ?? request?.all;
    const source = local ? "step" : "run";
    const row: EffortPlanEntry = {
      ...(step && { step }),
      modelPurpose,
      ...(suggestion && { suggestion }),
      ...(binding &&
        saved !== undefined && {
          setting: { source: binding.source, value: saved },
        }),
      ...(choice && { choice: { ...choice, source } }),
      effective: { source: "service_default" },
    };
    if (!model) {
      row.issue = "missing_model";
      if (binding?.catalogStatus) row.catalogStatus = binding.catalogStatus;
      return row;
    }
    const provider = "ref" in model;
    const choices = provider ? effortChoices(model) : [];
    if (choices) row.choices = choices;
    if (provider && model.catalogStatus)
      row.catalogStatus = model.catalogStatus;
    if (choice?.mode === "service_default" || (!choice && saved === null))
      return row;
    const fixed = choice
      ? choice.mode === "fixed"
        ? choice.value
        : undefined
      : saved;
    if (fixed) {
      row.effective = { source: choice ? source : "settings", value: fixed };
      if (!provider) row.issue = "unsupported_adapter";
      else if (!choices) row.warning = "unknown_effort";
      else if (!choices.includes(fixed)) row.issue = "unsupported_effort";
    } else if (suggestion) {
      if (!choices) row.warning = "unknown_suggestion";
      else if (!choices.includes(suggestion.value))
        row.warning = "unsupported_suggestion";
      else row.effective = suggestion;
    }
    return row;
  });
}

export function invocationModel(
  model: ResolvedModel,
  effort: EffortPlanEntry,
): ResolvedModel {
  if (!("ref" in model)) return model;
  const { options: _, ...ref } = model.ref;
  const value = effort.effective.value;
  return {
    ...model,
    ref: { ...ref, ...(value && { options: { reasoningEffort: value } }) },
  };
}
