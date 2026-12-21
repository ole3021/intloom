import { common, describeError } from "../i18n/common.ts";
import type { Target } from "../route.ts";
import { cliName } from "../operations/quote.ts";
import { prepareWorkspace } from "../operations/workspace.ts";
import { confirmUpgrade } from "../command/client.ts";
import { PromptCancelled } from "../command/prompts.ts";

async function start(options: Target) {
  try {
    (await import("@opentui/core")).resolveRenderLib();
  } catch (error) {
    throw new Error(`${common.launch(cliName)}\n${describeError(error)}`);
  }
  const { runWorkspace } = await import("./main.tsx");
  const context = await prepareWorkspace({
    ...options,
    async confirmUpgrade(plan) {
      const choice = await confirmUpgrade(plan, new AbortController().signal);
      if (!choice) throw new PromptCancelled();
      return choice;
    },
  });
  await runWorkspace({
    ...context,
    ...(options.dataDir && { dataDir: options.dataDir }),
  });
}
const options: Target = JSON.parse(process.argv[2] ?? "{}");
try {
  await start(options);
} catch (error) {
  if (error instanceof PromptCancelled) process.exitCode = 130;
  else {
    console.error(describeError(error, options.dataDir));
    process.exitCode = 1;
  }
}
