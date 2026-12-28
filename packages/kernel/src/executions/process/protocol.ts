import { randomUUID } from "node:crypto";
import {
  absolutePathSchema,
  acceptedAnswerSchema,
  askSubmissionSchema,
  compiledToolsSchema,
  compiledDefinitionSchema,
  definitionKindSchema,
  entryIdSchema,
  exportNameSchema,
  modelPurposeSchema,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";

import {
  pendingQuestionSchema,
  workflowProgressSchema,
} from "../../runs/contracts.ts";
import {
  executionContextInfoSchema,
  executionMetadataSchema,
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
export const migrationBindingSchema = z.strictObject({
  mode: z.literal("migration"),
  reference: referenceSchema,
});
const references = {
  entry: referenceSchema.extend({ kind: definitionKindSchema }),
  inputSchema: referenceSchema
    .extend({ property: z.literal("inputSchema").optional() })
    .optional(),
  mapInput: referenceSchema.optional(),
};
export const bindingSchema = z.strictObject({
  mode: z.literal("run"),
  entryId: entryIdSchema,
  definition: compiledDefinitionSchema,
  ...references,
  runId: z.uuid(),
  startedAt: z.iso.datetime(),
  workDir: absolutePathSchema,
  tempDir: absolutePathSchema,
  input: z.json(),
  workflow: workflowProgressSchema.optional(),
  collected: z.record(z.string(), z.json().array()).optional(),
  completedStep: z.strictObject({ value: z.json() }).optional(),
  stepAnswer: acceptedAnswerSchema.optional(),
  validation: z
    .strictObject({
      pending: pendingQuestionSchema,
      submission: askSubmissionSchema,
    })
    .optional(),
  skills: z.record(z.string(), absolutePathSchema),
  tools: compiledToolsSchema.optional(),
  ...executionContextInfoSchema.shape,
});
export type RunProcessBinding = z.infer<typeof bindingSchema>;
export const beginResultSchema = z.strictObject({
  executionId: z.uuid(),
  input: z.json(),
  metadata: executionMetadataSchema,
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
    modelPurpose: modelPurposeSchema.optional(),
    json: z.boolean(),
    tools: z.boolean(),
  }),
]);
const operationSchema = z.enum([
  "ready",
  "begin",
  "history.boundary",
  "execution.complete",
  "workflow.input",
  "workflow.ask",
  "question.validated",
  "step.start",
  "step.commit",
  "agent.generate",
  "agent.tool",
  "done",
  "answer",
  "answer.confirm",
  "stop",
  "question.update",
  "question.previous",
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
  "store.validate",
  "process.run",
  "web.search",
  "web.read",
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
