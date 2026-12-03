import { z } from "zod";

import { type AgentDefinition, agentDefinitionSchema } from "../exec/agent.ts";
import { type CodeDefinition, codeDefinitionSchema } from "../exec/code.ts";
import {
  type WorkflowDefinition,
  workflowDefinitionSchema,
} from "../exec/workflow.ts";
import { definitionKindSchema, type DefinitionKind } from "./compiled.ts";

export interface ReadIssue {
  readonly code: string;
  readonly message: string;
  readonly path: readonly (string | number)[];
}

type Definition =
  | { readonly kind: "code"; readonly value: CodeDefinition<never, unknown> }
  | { readonly kind: "agent"; readonly value: AgentDefinition }
  | { readonly kind: "workflow"; readonly value: WorkflowDefinition };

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
  if (typeof value === "object" && value !== null && "kind" in value)
    return definitionKindSchema.safeParse(value.kind).data;
}

export function readDefinition(
  namespace: Readonly<Record<string, unknown>>,
  exportName: string,
  expectedKind?: DefinitionKind,
): ({ readonly ok: true } & Definition) | ReadFailure {
  if (!Object.hasOwn(namespace, exportName)) return missingExport(exportName);
  const value = namespace[exportName];
  const kind = getDefinitionKind(value);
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
  const schema = {
    code: codeDefinitionSchema,
    agent: agentDefinitionSchema,
    workflow: workflowDefinitionSchema,
  }[kind];
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map(({ path, message }) => ({
        code: "INVALID_DEFINITION",
        path: [
          exportName,
          ...path.map((part) =>
            typeof part === "symbol" ? String(part) : part,
          ),
        ],
        message,
      })),
    };
  }
  return { ok: true, kind, value } as { readonly ok: true } & Definition;
}

export function readSchema(
  namespace: Readonly<Record<string, unknown>>,
  exportName: string,
): { readonly ok: true; readonly value: z.ZodType } | ReadFailure {
  if (!Object.hasOwn(namespace, exportName)) return missingExport(exportName);
  const value = namespace[exportName];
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
  const value = namespace[name];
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
