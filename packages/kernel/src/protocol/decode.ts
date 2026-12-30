import {
  absolutePathSchema,
  compiledInputSchema,
  unsealedLoomSchema,
  entryIdSchema,
  compiledDefinitionSchema,
  definitionKindSchema,
  loomDeclarationSchema,
  modelPurposeSchema,
  singleEntryId,
  packageIdentitySchema,
} from "@intloom/loom-sdk/framework";
import { catalogSchema, providerInfoSchema } from "../providers/contracts.ts";
import { effortPlanEntrySchema } from "./effort.ts";
import { stopResultSchema } from "./control.ts";
import { z } from "zod";
import { loomErrorDataSchema } from "../errors.ts";
import {
  localBuildBindingSchema,
  storeStatusSchema,
  installationSchema,
  loomUpgradeSchema,
  namedLoomBindingSchema,
} from "../installations/contracts.ts";
import type { RunStateEvent } from "./event.ts";
import { execution, history, historyDetail } from "./history.ts";
import { runOutcomeSchema } from "./outcome.ts";
import type { KernelOperations } from "./service.ts";
import {
  resumePreviewSchema,
  effectiveModelsSchema,
  loomSettingsSchema,
  workDirectoryChoiceSchema,
} from "./settings.ts";
import { question, submission, summary, snapshot, update } from "./state.ts";
import { runReadIssueSchema } from "../runs/contracts.ts";
import { projectResultSchema } from "../installations/project-contracts.ts";

const id = z.uuid();
const text = z.string().min(1);
const missing = z.strictObject({ status: z.literal("not-found") });
const found = z.literal("found");
const runId = z.strictObject({ runId: id });
const receipt = runId.extend({ requestId: id });
const usage = loomDeclarationSchema.shape.usage.removeDefault();
const preview = z.strictObject({
  fileOperations: unsealedLoomSchema.shape.fileOperations,
  existingPaths: z.array(text).optional(),
  store: storeStatusSchema.optional(),
  name: text,
  entries: z
    .array(
      z.strictObject({
        entryId: entryIdSchema,
        name: text.optional(),
        description: z.string().optional(),
        entryKind: definitionKindSchema,
        input: compiledInputSchema,
        requiredPurposes: z.array(modelPurposeSchema),
        steps: compiledDefinitionSchema.shape.steps,
        result: compiledDefinitionSchema.shape.result,
        output: loomDeclarationSchema.shape.output.removeDefault(),
      }),
    )
    .min(1)
    .optional(),
  defaultEntry: loomDeclarationSchema.shape.defaultEntry,
  entryId: entryIdSchema.optional(),
  entryKind: definitionKindSchema.optional(),
  description: z.string().optional(),
  requireWorkDir: z.boolean(),
  permissions: loomDeclarationSchema.shape.permissions.removeDefault(),
  input: compiledInputSchema.optional(),
  requiredPurposes: z.array(modelPurposeSchema),
  missingPurposes: z.array(modelPurposeSchema),
  effortPlan: z.array(effortPlanEntrySchema).optional(),
  effectiveModels: effectiveModelsSchema,
  workDir: workDirectoryChoiceSchema,
});
function validEntrySelection({
  entries,
  defaultEntry,
  entryId,
  entryKind,
  input,
}: z.infer<typeof preview>) {
  if (
    defaultEntry !== undefined &&
    !entries?.some((item) => item.entryId === defaultEntry)
  )
    return false;
  if (entryId === undefined)
    return !!entries && entries.length > 1 && !entryKind && !input;
  if (!input || !entryKind) return false;
  return entries
    ? entries.some(
        (item) => item.entryId === entryId && item.entryKind === entryKind,
      )
    : entryId === singleEntryId;
}
const installedPreview = preview
  .extend({ loom: namedLoomBindingSchema, usage })
  .refine(validEntrySelection);
const listed = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("available"),
    packageName: text,
    name: text,
    description: z.string().optional(),
    version: packageIdentitySchema.shape.version,
    source: z.enum(["npm-global", "npm-project", "project-file", "managed"]),
    usage,
  }),
  z.strictObject({
    status: z.literal("unavailable"),
    packageName: text,
    error: loomErrorDataSchema,
  }),
]);

const event = z.strictObject({
  cursor: text,
  entry: history,
  updateState: update.optional(),
});

const schemas = {
  project: projectResultSchema,
  providerCatalog: catalogSchema,
  listProviders: providerInfoSchema.array(),
  saveProvider: providerInfoSchema,
  removeProvider: z.strictObject({ status: z.literal("removed") }),
  setModel: z.strictObject({ status: z.literal("saved") }),
  resolveLoom: z.union([
    preview
      .extend({
        loom: localBuildBindingSchema,
        usage: z.literal("project").optional(),
      })
      .refine(validEntrySelection),
    installedPreview,
  ]),
  acquireLoom: installedPreview,
  listInstallations: installationSchema.array(),
  installLoom: installationSchema,
  useLoom: installationSchema,
  removeLoom: packageIdentitySchema,
  migrateLoom: storeStatusSchema,
  upgradeLoom: loomUpgradeSchema,
  listLooms: listed.array(),
  startRun: receipt,
  receipt: z.union([missing, receipt.extend({ status: found })]),
  retryFinalization: runId,
  pause: runId,
  abandonResume: runId,
  previewResume: resumePreviewSchema,
  resume: runId,
  state: z.union([missing, z.strictObject({ status: found, snapshot })]),
  result: z.discriminatedUnion("status", [
    missing,
    z.strictObject({ status: z.literal("not-ready") }),
    z.strictObject({ status: z.literal("ready"), outcome: runOutcomeSchema }),
  ]),
  locateRunFile: z.union([
    z.strictObject({
      status: z.enum([
        "not-found",
        "not-recorded",
        "outside-work-dir",
        "unavailable",
      ]),
    }),
    z.strictObject({
      status: z.literal("available"),
      path: absolutePathSchema,
    }),
  ]),
  history: z.union([
    missing,
    z.strictObject({
      status: found,
      entries: history.array(),
      nextCursor: text.optional(),
    }),
  ]),
  historyDetail: z.union([
    missing,
    z.strictObject({ status: found, entry: historyDetail }),
    z.strictObject({ status: found, execution }),
  ]),
  runs: z.strictObject({
    entries: summary.array(),
    issues: runReadIssueSchema.array().optional(),
    nextCursor: text.optional(),
  }),
  question: z.union([
    missing,
    z.strictObject({ status: found, runId: id, question }),
  ]),
  answer: submission,
  cancel: z.strictObject({
    status: z.enum([
      "not-found",
      "requested",
      "already-requested",
      "finalizing",
      "ended",
    ]),
  }),
  getSettings: loomSettingsSchema,
  effectiveSettings: effectiveModelsSchema,
  setSettings: z.strictObject({ status: z.literal("saved") }),
  stop: stopResultSchema,
} satisfies Record<keyof KernelOperations, z.ZodType>;

function match(expected: unknown, actual: unknown, key: string) {
  if (expected !== undefined && expected !== actual)
    throw new Error(`Kernel response has an unexpected ${key}`);
}

export function decodeResult<K extends keyof KernelOperations>(
  operation: K,
  value: unknown,
  request?: unknown,
): KernelOperations[K]["result"] {
  const result = schemas[operation].parse(value);
  if (request && typeof request === "object" && !Array.isArray(result)) {
    if ("name" in request && "name" in result) {
      const pkg = "loom" in result ? result.loom : result;
      match(request.name, pkg.name, "package name");
      if ("version" in request && "version" in pkg)
        match(request.version, pkg.version, "package version");
    }
    if ("requestId" in request && "requestId" in result)
      match(request.requestId, result.requestId, "requestId");
    if ("entryId" in request && "requiredPurposes" in result)
      match(request.entryId, result.entryId, "entryId");
    if ("questionId" in request && "question" in result)
      match(request.questionId, result.question.questionId, "questionId");
    if ("runId" in request) {
      if ("runId" in result) match(request.runId, result.runId, "runId");
      if ("snapshot" in result)
        match(request.runId, result.snapshot.state.runId, "runId");
      if ("outcome" in result)
        match(request.runId, result.outcome.runId, "runId");
      if ("entries" in result && !("loom" in result))
        for (const row of result.entries)
          match(request.runId, row.runId, "runId");
      if ("entry" in result || "execution" in result) {
        if ("entry" in result) {
          match(request.runId, result.entry.runId, "runId");
          if (!("historyId" in request))
            throw new Error("Expected execution detail");
          match(request.historyId, result.entry.historyId, "historyId");
          if (
            result.entry.type === "created" ||
            result.entry.type === "finished"
          )
            match(request.runId, result.entry.data.runId, "runId");
        } else {
          match(request.runId, result.execution.runId, "runId");
          if (!("executionId" in request))
            throw new Error("Expected history detail");
          match(
            request.executionId,
            result.execution.executionId,
            "executionId",
          );
        }
      }
    }
  }
  // Keep business JSON intact. Schema parsing can drop a literal "__proto__" key.
  return value as KernelOperations[K]["result"];
}

export function decodeEvent(value: unknown, runId?: string): RunStateEvent {
  const decoded = event.parse(value);
  const { entry, updateState } = decoded;
  match(runId, entry.runId, "runId");
  if (updateState) {
    match(entry.runId, updateState.runId, "runId");
    match(decoded.cursor, updateState.cursor, "cursor");
    const { question, execution, file } = updateState.change;
    if (question) {
      if (entry.type !== "question")
        throw new Error("Unexpected question delta");
      match(entry.questionId, question.questionId, "questionId");
      match(entry.executionId, question.executionId, "executionId");
      match(entry.status, question.status, "status");
    }
    if (execution) {
      const toolStarted =
        entry.type === "tool-call" &&
        entry.status === "running" &&
        execution.kind === "agent";
      if (
        entry.type !== "execution" &&
        entry.type !== "agent-receipt" &&
        !toolStarted
      )
        throw new Error("Unexpected execution delta");
      match(entry.executionId, execution.executionId, "executionId");
    }
    if (file) {
      if (entry.type !== "storage") throw new Error("Unexpected file delta");
      match(entry.path, file.path, "path");
      match(entry.change, file.change, "change");
    }
  }
  return value as RunStateEvent;
}
