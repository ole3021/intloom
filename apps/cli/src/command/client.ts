import type { Common } from "./options.ts";
import type { KernelUpgradePlan } from "@intloom/kernel/protocol";
import { location } from "../operations/location.ts";
import { messages as m } from "./messages.ts";
import { canPrompt, loadPrompts } from "./prompts.ts";
import { writeText } from "./terminal.ts";
export { location };

export function upgradeText(plan: KernelUpgradePlan) {
  const lines = [`Kernel  ${plan.fromVersion} → ${plan.toVersion}`];
  if (plan.busy) lines.push(m.upgradeBusy);
  if (plan.runs.length) {
    if (plan.legacy) lines.push(m.legacyKernel);
    for (const run of plan.runs) {
      lines.push(
        [
          m.upgradeAction[run.action],
          run.name,
          run.step,
          run.runId,
          run.needsEnvironment ? m.supplyEnv : undefined,
        ]
          .filter(Boolean)
          .join("  "),
      );
    }
    if (plan.runs.some((run) => run.action === "pause"))
      lines.push(m.retryRisk);
  }
  return lines;
}

export async function confirmUpgrade(
  plan: KernelUpgradePlan,
  signal: AbortSignal,
) {
  writeText(upgradeText(plan), 1, "waiting");
  const prompt = await loadPrompts("kernel upgrade", signal);
  return prompt.one<boolean | "wait">(m.upgradeChoice, [
    { value: "wait", label: m.waitForRuns },
    ...(!plan.busy ? [{ value: true, label: m.proceedUpgrade }] : []),
    { value: false, label: m.keepKernel },
  ]);
}

export async function clientFor(
  flags: Common & { env?: readonly string[]; globalModulesDir?: string },
  signal: AbortSignal,
  mode: "auto" | "read" | "confirm" | "wait" = "auto",
) {
  const { acquireKernel } = await import("@intloom/kernel/client");
  return acquireKernel(
    {
      ...location(flags),
      readOnly: mode === "read",
      confirmUpgrade: (plan) => {
        if (mode === "confirm") return true;
        if (mode === "wait") return "wait";
        return mode === "auto" &&
          canPrompt(flags) &&
          process.env.TERM !== "dumb"
          ? confirmUpgrade(plan, signal)
          : false;
      },
      ...(flags.env && { omitStartupEnv: flags.env }),
      ...(flags.globalModulesDir && {
        globalModulesDir: flags.globalModulesDir,
      }),
    },
    signal,
  );
}
