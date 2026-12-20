import type {
  EffortChoice,
  EffortPlanEntry,
  RunEffort,
} from "@intloom/kernel/protocol";
import { UsageError } from "./errors.ts";
import { messages as m } from "./messages.ts";
import { option } from "./options.ts";

export type EffortFlags = {
  effort?: string;
  stepEffort?: string[];
};

export const effortOptions = {
  effort: option("LEVEL", m.runEffort),
  stepEffort: {
    ...option("STEP=LEVEL", m.stepEffort),
    variadic: true,
  },
} as const;

function choice(value: string): EffortChoice {
  if (value === "@author") return { mode: "author" };
  if (value === "@service") return { mode: "service_default" };
  return { mode: "fixed", value };
}

export async function runEffort(
  flags: EffortFlags,
): Promise<{ reasoningEffort?: RunEffort }> {
  if (!flags.effort && !flags.stepEffort?.length) return {};
  const steps = new Map<string, EffortChoice>();
  for (const spec of flags.stepEffort ?? []) {
    const split = spec.lastIndexOf("=");
    if (split < 1 || split === spec.length - 1)
      throw new UsageError((t) => t.stepEffortSyntax);
    const name = spec.slice(0, split);
    if (steps.has(name)) throw new UsageError((t) => t.duplicateStepEffort);
    steps.set(name, choice(spec.slice(split + 1)));
  }
  const { runEffortSchema } = await import("@intloom/kernel/protocol");
  const result = runEffortSchema.safeParse({
    ...(flags.effort && { all: choice(flags.effort) }),
    ...(steps.size && { steps: Object.fromEntries(steps) }),
  });
  if (!result.success) throw new UsageError((t) => t.invalidEffort);
  return { reasoningEffort: result.data };
}

export async function savedEffort(input: string) {
  const { effortChoiceSchema } = await import("@intloom/kernel/protocol");
  const parsed = effortChoiceSchema.safeParse(choice(input));
  if (!parsed.success) throw new UsageError((t) => t.invalidEffort);
  if (parsed.data.mode === "author") return {};
  return {
    options: {
      reasoningEffort: parsed.data.mode === "fixed" ? parsed.data.value : null,
    },
  };
}

export function effortText(entry: EffortPlanEntry, request?: string) {
  const {
    step,
    modelPurpose,
    effective,
    setting,
    choice,
    suggestion,
    warning,
    issue,
  } = entry;
  const t = m.effort;
  const parts = [step, modelPurpose];
  const scope = choice?.source === "step" ? t.single : t.run;
  if (issue) {
    const requested = choice?.mode === "fixed" ? choice.value : setting?.value;
    parts.push(t[issue], requested ?? undefined);
  } else {
    parts.push(request ?? effective.value ?? t.service_default);
    const sources = [];
    if (choice) {
      const flag =
        choice.mode === "author"
          ? "@author"
          : choice.mode === "service_default"
            ? "@service"
            : "";
      sources.push(flag ? `${scope} ${flag}` : scope);
    } else if (setting) {
      sources.push(t[setting.source]);
    }
    if (
      suggestion &&
      choice?.mode !== "fixed" &&
      effective.source === suggestion.source
    )
      sources.push(t[suggestion.source]);
    if (sources.length) parts.push(`(${sources.join(" → ")})`);
  }
  if (choice && setting)
    parts.push(`${t[setting.source]} ${setting.value ?? "@service"}`);
  if (
    suggestion &&
    (issue ||
      choice?.mode === "fixed" ||
      effective.source !== suggestion.source)
  )
    parts.push(`${t[suggestion.source]} ${suggestion.value}`);
  if (warning) parts.push(`${m.modelWarning}  ${t[warning]}`);
  if (entry.catalogStatus && entry.catalogStatus !== "synced")
    parts.push(m.catalogStatus[entry.catalogStatus]);
  return parts.filter(Boolean).join("  ");
}
