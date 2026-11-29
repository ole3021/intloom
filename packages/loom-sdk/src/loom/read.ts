import { z } from "zod";
import type { Diagnostic } from "../diagnostic.ts";
import { type AgentDefinition, agentDefinitionSchema } from "../exec/agent.ts";
import { type CodeDefinition, codeDefinitionSchema } from "../exec/code.ts";
import { getExecKind } from "../exec/types.ts";
import {
  type WorkflowDefinition,
  workflowDefinitionSchema,
} from "../exec/workflow.ts";
import type { DefinitionKind } from "./compiled.ts";

type Definition =
  | { readonly kind: "code"; readonly value: CodeDefinition<never, unknown> }
  | { readonly kind: "agent"; readonly value: AgentDefinition }
  | { readonly kind: "workflow"; readonly value: WorkflowDefinition };

type ReadFailure = {
  readonly ok: false;
  readonly diagnostics: readonly Diagnostic[];
};

function missingExport(name: string): ReadFailure {
  return {
    ok: false,
    diagnostics: [
      {
        code: "MISSING_EXPORT",
        path: [name],
        message: `Missing export '${name}'`,
      },
    ],
  };
}

export function getDefinitionKind(value: unknown): DefinitionKind | undefined {
  return typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    value.kind === "workflow"
    ? "workflow"
    : getExecKind(value);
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
      diagnostics: [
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
      diagnostics: parsed.error.issues.map(({ path, message }) => ({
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
        diagnostics: [
          {
            code: "INVALID_SCHEMA",
            path: [exportName],
            message: "Expected a Zod schema",
          },
        ],
      };
}
