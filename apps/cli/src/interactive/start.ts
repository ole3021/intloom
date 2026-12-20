import { common, describeError } from "../i18n/common.ts";
import type { Target } from "../route.ts";
import { cliName } from "../operations/quote.ts";
import { prepareWorkspace } from "../operations/workspace.ts";

async function start(options: Target) {
  try {
    (await import("@opentui/core")).resolveRenderLib();
  } catch (error) {
    throw new Error(`${common.launch(cliName)}\n${describeError(error)}`);
  }
  const { runWorkspace } = await import("./main.tsx");
  const context = await prepareWorkspace(options);
  await runWorkspace({
    ...context,
    ...(options.dataDir && { dataDir: options.dataDir }),
  });
}
const options: Target = JSON.parse(process.argv[2] ?? "{}");
try {
  await start(options);
} catch (error) {
  console.error(describeError(error, options.dataDir));
  process.exitCode = 1;
}
