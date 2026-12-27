import { z } from "zod";
import type { KeyValueStorage } from "@intloom/loom-sdk/framework";
import type { ToolScope } from "../../tools/scope.ts";
import type { Operation } from "./protocol.ts";
import type { RunRecord } from "../../runs/contracts.ts";
import type { BoundEntry, BoundLoom } from "../../installations/compiled.ts";
import type { ExecutionContextInfo } from "../contracts.ts";

export function processBinding(
  run: RunRecord,
  { entryId, references, definition, tools }: BoundEntry,
  skills: BoundLoom["skills"],
  context: ExecutionContextInfo,
) {
  const { workDir, tempDir, input, runId, workflow } = run;
  const stepAnswer =
    workflow &&
    run.questions.find(
      (item) =>
        item.origin === "workflow" &&
        item.step === workflow.next &&
        item.answer,
    )?.answer;
  return {
    mode: "run",
    runId,
    entryId,
    ...references,
    definition,
    startedAt: run.createdAt,
    skills,
    ...(tools && { tools }),
    ...(workflow && { workflow }),
    ...(stepAnswer && { stepAnswer }),
    workDir,
    tempDir,
    input,
    ...context,
  };
}
export const callSchema = z.strictObject({
  executionId: z.uuid(),
  input: z.unknown(),
});

export async function handleToolRequest(
  operation: Operation,
  raw: unknown,
  activeExecutionId: string,
  scope: ToolScope,
  getStore: (scope: "run" | "loom") => Promise<KeyValueStorage>,
): Promise<unknown> {
  const { executionId, input } = callSchema.parse(raw);
  if (executionId !== activeExecutionId) throw new Error("Unknown execution");
  scope.signal.throwIfAborted();
  if (operation.startsWith("fs.")) {
    const name = operation.slice(3) as keyof ToolScope["fs"];
    return scope.fs[name](input as never);
  }
  if (operation === "web.search") return scope.web.search(input as never);
  if (operation === "web.read") return scope.web.read(input as never);
  if (operation === "process.run") return scope.process.run(input as never);
  if (!operation.startsWith("store."))
    throw new Error(`Unexpected execution request: ${operation}`);
  const { scope: selected, ...args } = z
    .looseObject({ scope: z.enum(["run", "loom"]).default("run") })
    .parse(input);
  const store = await getStore(selected);
  return handleStoreRequest(operation, args, store);
}

export function handleStoreRequest(
  operation: Operation,
  args: unknown,
  store: KeyValueStorage,
) {
  if (operation === "store.list")
    return store.list(z.looseObject({}).parse(args));
  const item = z
    .strictObject({ key: z.string(), value: z.unknown().optional() })
    .parse(args);
  if (operation === "store.get") return store.get(item.key);
  if (operation === "store.delete") return store.delete(item.key);
  if (operation === "store.set")
    return store.set(item.key, item.value as never);
  throw new Error(`Unexpected execution request: ${operation}`);
}
