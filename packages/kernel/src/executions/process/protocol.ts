import { randomUUID } from "node:crypto";
import {
  absolutePathSchema,
  compiledToolsSchema,
  definitionKindSchema,
  exportNameSchema,
  thinkingSchema,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import { modelSettingsSchema } from "../../settings.ts";
import { workflowProgressSchema } from "../../runs/contracts.ts";
import {
  exeContextInfoSchema,
  exeMetadataSchema,
  runtimeInfoSchema,
} from "../contracts.ts";
import { jsonText } from "../../persistence/json.ts";
import {
  fromErrorData,
  LoomError,
  loomErrorDataSchema,
  toErrorData,
} from "../../errors.ts";

const referenceSchema = z.strictObject({
  module: absolutePathSchema,
  export: exportNameSchema,
});
const references = {
  entry: referenceSchema.extend({ kind: definitionKindSchema }),
  inputSchema: referenceSchema
    .extend({ property: z.literal("inputSchema").optional() })
    .optional(),
  fromEntryInput: referenceSchema.optional(),
};
export const bindingSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("inspect"), ...references }),
  z.strictObject({
    mode: z.literal("run"),
    ...references,
    runId: z.uuid(),
    startedAt: z.iso.datetime(),
    workDir: absolutePathSchema,
    tempDir: absolutePathSchema,
    input: z.json(),
    workflow: workflowProgressSchema.optional(),
    skills: z.record(z.string(), absolutePathSchema),
    tools: compiledToolsSchema.optional(),
    ...exeContextInfoSchema.shape,
  }),
]);
export type RunProcessBinding = Extract<
  z.infer<typeof bindingSchema>,
  { mode: "run" }
>;
export const beginResultSchema = z.strictObject({
  exeId: z.uuid(),
  input: z.json(),
  metadata: exeMetadataSchema,
});
export const beginCallSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("code"),
    publicInput: z.json().optional(),
    input: z.json(),
    runtime: runtimeInfoSchema,
  }),
  z.strictObject({
    kind: z.literal("agent"),
    input: z.json(),
    thinking: thinkingSchema.optional(),
    json: z.boolean(),
    tools: z.boolean(),
  }),
]);
export const loomInspectionSchema = z.strictObject({
  input: z.strictObject({
    kind: z.enum(["default", "custom"]),
    schema: z.record(z.string(), z.json()).optional(),
  }),
  requiredModels: z.array(modelSettingsSchema.keyof()),
  steps: z.array(z.string()).optional(),
});
const operationSchema = z.enum([
  "ready",
  "begin",
  "history.boundary",
  "exe.complete",
  "workflow.prepare",
  "step.start",
  "step.commit",
  "agent.generate",
  "agent.tool",
  "storage.save",
  "inspected",
  "done",
  "answer",
  "answer.confirm",
  "stop",
  "question.update",
  "fs.save",
  "fs.read",
  "fs.write",
  "fs.mkdir",
  "fs.stat",
  "fs.list",
  "fs.remove",
  "fs.mkdtemp",
  "store.get",
  "store.set",
  "store.delete",
  "store.list",
  "process.run",
]);
export type Operation = z.infer<typeof operationSchema>;
const messageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("request"),
    id: z.uuid(),
    operation: operationSchema,
    data: z.unknown(),
  }),
  z.strictObject({
    type: z.literal("response"),
    id: z.uuid(),
    value: z.unknown().optional(),
    error: loomErrorDataSchema.optional(),
  }),
  z.strictObject({ type: z.literal("cancel"), reason: z.string() }),
]);
export type Message = z.infer<typeof messageSchema>;
export type RequestHandler = (
  operation: Operation,
  data: unknown,
) => Promise<unknown>;

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class Peer {
  readonly #pending = new Map<
    string,
    { resolve: (value: unknown) => void; reject: (error: unknown) => void }
  >();
  #closed: Error | undefined;
  constructor(
    private readonly send: (message: Message) => Promise<void>,
    private readonly handle: RequestHandler,
    private readonly fail: (error: Error) => void,
    private readonly cancel: (reason: string) => void = () => {},
  ) {}

  request<T = unknown>(operation: Operation, data: unknown): Promise<T> {
    if (this.#closed) return Promise.reject(this.#closed);
    const id = randomUUID();
    const payload = JSON.parse(jsonText(data));
    return new Promise<T>((resolve, reject) => {
      this.#pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
      });
      void this.send({ type: "request", id, operation, data: payload }).catch(
        (error: unknown) => {
          this.#pending.delete(id);
          reject(error);
        },
      );
    });
  }

  receive(raw: unknown): void {
    const parsed = messageSchema.safeParse(raw);
    if (!parsed.success) {
      this.fail(parsed.error);
      return;
    }
    const message = parsed.data;
    if (message.type === "cancel") {
      this.cancel(message.reason);
      return;
    }
    if (message.type === "response") {
      const pending = this.#pending.get(message.id);
      if (!pending) return;
      this.#pending.delete(message.id);
      if (message.error) {
        pending.reject(fromErrorData(message.error));
      } else pending.resolve(message.value);
      return;
    }
    void (async () => {
      let response: Message;
      try {
        const value = await this.handle(message.operation, message.data);
        response = {
          type: "response",
          id: message.id,
          ...(value === undefined
            ? {}
            : { value: JSON.parse(jsonText(value)) }),
        };
      } catch (error) {
        response = {
          type: "response",
          id: message.id,
          error: toErrorData(
            error instanceof LoomError
              ? error
              : new LoomError("internal", "Kernel operation failed", {
                  cause: error,
                }),
          ),
        };
      }
      await this.send(response);
    })().catch((error: unknown) =>
      this.fail(error instanceof Error ? error : new Error(String(error))),
    );
  }

  abort(reason: string): Promise<void> {
    return this.send({ type: "cancel", reason });
  }
  close(error = new Error("Execution process disconnected")): void {
    this.#closed = error;
    for (const pending of this.#pending.values()) pending.reject(error);
    this.#pending.clear();
  }
}
