import { fileURLToPath } from "node:url";
import { code } from "@intloom/loom-sdk";
import { z } from "zod";

export const inputSchema = z.object({ message: z.string().min(1), fail: z.boolean().default(false) });

export default code({
  inputSchema,
  outputSchema: z.object({ message: z.string(), prior: z.number(), current: z.number() }),
  async fn(input, context) {
    if (context.mode !== "run") throw new Error("Run mode required");
    const receipt = await context.process.run({
      command: process.execPath,
      args: [fileURLToPath(new URL("../harness.mjs", import.meta.url)), input.message, String(input.fail)],
      cwd: context.workDir,
      timeoutMs: 5000,
    });
    if (receipt.status !== "exited" || receipt.exitCode !== 0) throw new Error(`Harness failed: ${receipt.status}/${receipt.exitCode}`);
    const prior = Number((await context.storage.get("count", { scope: "loom" })) ?? 0);
    await context.storage.set("count", prior + 1, { scope: "loom" });
    await context.fs.save({ path: `${context.workDir}/receipt-${prior + 1}.txt`, content: receipt.stdout });
    return { message: receipt.stdout, prior, current: prior + 1 };
  },
});
