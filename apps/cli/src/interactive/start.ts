import { common, describeError } from "../i18n/common.ts";
import type { Target } from "../route.ts";
import { prepareWorkspace } from "../operations/workspace.ts";

async function start() {
  const commandName = process.env.INTLOOM_CLI_NAME ?? "intloom";
  const options: Target = JSON.parse(process.argv[2] ?? "{}");
  try {
    (await import("@opentui/core")).resolveRenderLib();
  } catch (error) {
    throw new Error(`${common.launch(commandName)}\n${describeError(error)}`);
  }
  const { runWorkspace } = await import("./main.tsx");
  const context = await prepareWorkspace(options);
  await runWorkspace({
    ...context,
    commandName,
    ...(options.dataDir && { dataDir: options.dataDir }),
  });
}
try {
  await start();
} catch (error) {
  console.error(describeError(error));
  process.exitCode = 1;
}
