import { fileURLToPath } from "node:url";
import { code, workflow } from "@intloom/loom-sdk";
import { z } from "zod";
const inputSchema = z.object({ label: z.string() });
const initialize = code({ inputSchema, outputSchema: z.number(), async fn(_input, context) {
  const count = Number(await context.storage.get("initializerRuns", { scope: "loom" }) ?? 0) + 1;
  await context.storage.set("initializerRuns", count, { scope: "loom" });
  return count;
} });
const finish = code({ inputSchema, outputSchema: z.object({ initializerRuns: z.number(), text: z.string() }), async fn(_input, context) {
  if (context.mode !== "run") throw new Error("Run mode required");
  const receipt = await context.process.run({ command: process.execPath, args: [fileURLToPath(new URL("../wait.mjs", import.meta.url))], cwd: context.workDir });
  if (receipt.exitCode !== 0) throw new Error("Wait process failed");
  return { initializerRuns: Number(await context.storage.get("initializerRuns", { scope: "loom" })), text: receipt.stdout };
} });
export default workflow(inputSchema)
  .step("initialize", { exec: initialize, input: { transform: (_previous, step) => step.input } })
  .step("finish", { exec: finish, input: { transform: (_previous, step) => step.input } })
  .build();
