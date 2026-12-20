import { z } from "zod";
import { join } from "node:path";
import {
  storageSaveSchema,
  type KeyValueStorage,
} from "@intloom/loom-sdk/framework";
import type { ToolScope } from "../../tools/scope.ts";
import { LoomError } from "../../errors.ts";
import type { Operation } from "./protocol.ts";
export const callSchema = z.strictObject({
  exeId: z.uuid(),
  input: z.unknown(),
});

export async function handleToolRequest(
  operation: Operation,
  raw: unknown,
  activeExeId: string,
  scope: ToolScope,
  workDir: string,
  getStore: (scope: "run" | "loom") => Promise<KeyValueStorage>,
): Promise<unknown> {
  const { exeId, input } = callSchema.parse(raw);
  if (exeId !== activeExeId) throw new Error("Unknown execution");
  scope.signal.throwIfAborted();
  if (operation === "storage.save") {
    const { filename, content, description } = storageSaveSchema.parse(input);
    try {
      await scope.fs.save({
        path: join(workDir, filename),
        content,
        description,
      });
      return "saved";
    } catch (error) {
      if (error instanceof LoomError && error.details?.code === "EEXIST")
        return "exists";
      throw error;
    }
  }
  if (operation.startsWith("fs.")) {
    const name = operation.slice(3) as keyof ToolScope["fs"];
    return scope.fs[name](input as never);
  }
  if (operation === "process.run") return scope.process.run(input as never);
  if (!operation.startsWith("store."))
    throw new Error(`Unexpected execution request: ${operation}`);
  const { scope: selected, ...args } = z
    .looseObject({ scope: z.enum(["run", "loom"]).default("run") })
    .parse(input);
  const store = await getStore(selected);
  if (operation === "store.list") return store.list(args);
  const item = z
    .strictObject({ key: z.string(), value: z.unknown().optional() })
    .parse(args);
  if (operation === "store.get") return store.get(item.key);
  if (operation === "store.delete") return store.delete(item.key);
  if (operation === "store.set")
    return store.set(item.key, item.value as never);
  throw new Error(`Unexpected execution request: ${operation}`);
}
