import { z } from "zod";

import { type AgentDefinition, agentDefinitionSchema } from "../exec/agent.ts";
import { type CodeDefinition, codeDefinitionSchema } from "../exec/code.ts";
import {
  type WorkflowDefinition,
  workflowDefinitionSchema,
} from "../exec/workflow/definition.ts";
import { definitionKindSchema, type DefinitionKind } from "./compiled.ts";
import { inputDisplaySchema } from "./display.ts";

export interface ReadIssue {
  readonly code: string;
  readonly message: string;
  readonly path: readonly (string | number)[];
}

const entrySchema = z.strictObject({
  kind: z.literal("entry"),
  exec: z.unknown(),
  inputSchema: z.instanceof(z.ZodType).optional(),
  inputDescription: inputDisplaySchema.optional(),
  toEntryOutput: z
    .custom<(this: void, value: unknown, input: unknown) => unknown>(
      (value) => typeof value === "function",
      "Expected an entry output adapter",
    )
    .optional(),
  fromEntryInput: z
    .custom<EntryTransform>(
      (value) => typeof value === "function",
      "Expected an entry adapter",
    )
    .optional(),
});

type Entry = z.infer<typeof entrySchema>;

function isEntry(value: unknown): value is { kind: "entry"; exec?: unknown } {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    value.kind === "entry"
  );
}

type Definition =
  | { readonly kind: "code"; readonly value: CodeDefinition<never, unknown> }
  | { readonly kind: "agent"; readonly value: AgentDefinition }
  | { readonly kind: "workflow"; readonly value: WorkflowDefinition };

type ReadDefinition = {
  readonly ok: true;
  readonly entry?: Entry;
} & Definition;

type ReadFailure = {
  readonly ok: false;
  readonly issues: readonly ReadIssue[];
};

function missingExport(name: string): ReadFailure {
  return {
    ok: false,
    issues: [
      {
        code: "MISSING_EXPORT",
        path: [name],
        message: `Missing export '${name}'`,
      },
    ],
  };
}

export function getDefinitionKind(value: unknown): DefinitionKind | undefined {
  if (isEntry(value)) value = value.exec;
  if (typeof value === "object" && value !== null && "kind" in value)
    return definitionKindSchema.safeParse(value.kind).data;
}

export function readDefinition(
  namespace: Readonly<Record<string, unknown>>,
  exportName: string,
  expectedKind?: DefinitionKind,
): ReadDefinition | ReadFailure {
  if (!Object.hasOwn(namespace, exportName)) return missingExport(exportName);
  const item = namespace[exportName];
  const kind = getDefinitionKind(item);
  if (!kind || (expectedKind && kind !== expectedKind)) {
    return {
      ok: false,
      issues: [
        {
          code: "INVALID_DEFINITION",
          path: [exportName],
          message: expectedKind
            ? `Expected a ${expectedKind} definition`
            : "Expected a Code, Agent or Workflow definition",
        },
      ],
    };
  }
  let entry: Entry | undefined;
  if (isEntry(item)) {
    const wrapped = entrySchema.safeParse(item);
    if (!wrapped.success) return invalidDefinition(exportName, wrapped.error);
    entry = wrapped.data;
  }
  const value = entry ? entry.exec : item;
  const schema = {
    code: codeDefinitionSchema,
    agent: agentDefinitionSchema,
    workflow: workflowDefinitionSchema,
  }[kind];
  const parsed = schema.safeParse(value);
  if (!parsed.success)
    return invalidDefinition(exportName, parsed.error, !!entry);
  if (entry?.toEntryOutput && parsed.data.kind === "workflow")
    return {
      ok: false,
      issues: [
        {
          code: "INVALID_DEFINITION",
          path: [exportName, "toEntryOutput"],
          message:
            "A Workflow delivers its terminal Step result. Map it in the Step output transform.",
        },
      ],
    };
  if (entry && parsed.data.kind === "workflow" && parsed.data.inputSchema) {
    if (entry.inputSchema)
      return {
        ok: false,
        issues: [
          {
            code: "INVALID_DEFINITION",
            path: [exportName, "inputSchema"],
            message:
              "Declare the public input schema on either the entry or its Workflow",
          },
        ],
      };
    entry.inputSchema = parsed.data.inputSchema;
  }
  return { ok: true, kind, value, ...(entry && { entry }) } as ReadDefinition;
}

function invalidDefinition(
  name: string,
  error: z.ZodError,
  wrapped = false,
): ReadFailure {
  return {
    ok: false,
    issues: error.issues.map(({ path, message }) => ({
      code: "INVALID_DEFINITION",
      path: [
        name,
        ...(wrapped ? ["exec"] : []),
        ...path.map((part) => (typeof part === "symbol" ? String(part) : part)),
      ],
      message,
    })),
  };
}

export function readSchema(
  namespace: Readonly<Record<string, unknown>>,
  exportName: string,
): { readonly ok: true; readonly value: z.ZodType } | ReadFailure {
  if (!Object.hasOwn(namespace, exportName)) return missingExport(exportName);
  let value = namespace[exportName];
  if (isEntry(value)) {
    const result = readDefinition(namespace, exportName);
    if (!result.ok) return result;
    value = result.entry?.inputSchema;
  }
  return value instanceof z.ZodType
    ? { ok: true, value }
    : {
        ok: false,
        issues: [
          {
            code: "INVALID_SCHEMA",
            path: [exportName],
            message: "Expected a Zod schema",
          },
        ],
      };
}

type EntryTransform = (this: void, input: unknown) => unknown;

export function readEntryTransform(
  namespace: Readonly<Record<string, unknown>>,
  name: string,
): { readonly ok: true; readonly value: EntryTransform } | ReadFailure {
  if (!Object.hasOwn(namespace, name)) return missingExport(name);
  let value = namespace[name];
  if (isEntry(value)) {
    const result = readDefinition(namespace, name);
    if (!result.ok) return result;
    value = result.entry?.fromEntryInput;
  }
  if (typeof value === "function")
    return { ok: true, value: value as EntryTransform };
  return {
    ok: false,
    issues: [
      {
        code: "INVALID_TRANSFORM",
        path: [name],
        message: "fromEntryInput must reference a function",
      },
    ],
  };
}
