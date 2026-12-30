import { planEffort, type ExecutionPlan } from "./effort.ts";
import {
  formatStepPath,
  workflowNodeAt,
  type StepPath,
} from "@intloom/loom-sdk/framework";
import type { RunEffort } from "../protocol/effort.ts";

import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { LoomError } from "../errors.ts";
import { resolveWorkDirectory, loomDataKey, runDirectory } from "../paths.ts";
import { snapshotJsonValue } from "../persistence/json.ts";
import {
  bindSelected,
  projectSelectionError,
  resolveLocal,
} from "../installations/binding.ts";
import { checkProjectPaths, requireProject } from "../installations/project.ts";
import { writeConfig } from "../persistence/config.ts";
import { projectConfigFile } from "../paths.ts";
import {
  resolveLoomSchema,
  localSelectionSchema,
  type ResolveLoomInput,
  type LocalLoomSelection,
  type ResolvedLoom,
  type ResolvedLocalLoom,
} from "../installations/contracts.ts";
import {
  selectEntry,
  type BoundEntry,
  type BoundLoom,
} from "../installations/compiled.ts";
import type { openNpmLooms } from "../installations/npm.ts";
import type { openBuilds } from "../installations/artifacts.ts";
import {
  missingPurposesError,
  resolveSettings,
  scopeForLoom,
  type ModelSettings,
  type WorkDirectoryChoice,
} from "../settings.ts";
import type { openDataResources } from "../data.ts";
import {
  startRunSchema,
  resumeReason,
  type RunRecord,
  type StartRunInput,
  type RuntimeOwner,
} from "./contracts.ts";

export interface Scheduling {
  owner: RuntimeOwner;
  ensureOpen(): void;
  launch(
    run: RunRecord,
    bound: BoundLoom,
    plan: ExecutionPlan,
    env?: Readonly<Record<string, string>>,
  ): void;
}
export function createAdmissions({
  data,
  runs,
  settings,
  providers,
  modelOverrides,
  npmLooms,
  generations,
  builds,
  owner,
  ensureOpen,
  launch,
}: Scheduling &
  Pick<
    Awaited<ReturnType<typeof openDataResources>>,
    "data" | "runs" | "settings" | "providers" | "generations"
  > & {
    modelOverrides: ModelSettings | undefined;
    npmLooms: Awaited<ReturnType<typeof openNpmLooms>>;
    builds: ReturnType<typeof openBuilds>;
  }) {
  async function settingsFor(
    loom: RunRecord["loom"],
    bound: BoundLoom,
    selected: BoundEntry | undefined,
    effort?: RunEffort,
    execute = false,
    recorded?: RunRecord["executionSettings"],
  ) {
    const requiredPurposes =
      selected?.definition.requiredPurposes ?? bound.requiredPurposes;
    const resolved = await resolveSettings(
      settings,
      scopeForLoom(loom),
      providers,
      modelOverrides,
      execute ? requiredPurposes : undefined,
      true,
      recorded?.models,
    );
    return {
      ...resolved,
      effortPlan: selected
        ? planEffort(
            selected.definition,
            resolved.models,
            resolved.effectiveModels,
            effort,
          )
        : [],
      missingPurposes: requiredPurposes.filter(
        (purpose) => resolved.models[purpose] === undefined,
      ),
    };
  }

  async function workDirectoryFor(
    loom: StartRunInput["loom"],
    required: boolean,
    saved: string | undefined,
    requested?: string,
  ): Promise<WorkDirectoryChoice> {
    const path =
      requested === undefined
        ? undefined
        : await resolveWorkDirectory(requested, data.dataDir);
    if ("projectDir" in loom && loom.projectDir) {
      if (path !== undefined && path !== loom.projectDir)
        throw new LoomError(
          "validation",
          "A project-only Loom uses its project root as workDir",
          {
            details: { projectDir: loom.projectDir, workDir: path },
          },
        );
      return { source: "project", path: loom.projectDir };
    }
    if (path !== undefined) return { source: "request", path };
    // A moved directory must remain visible for repair. Admission checks it if selected.
    if (saved !== undefined) return { source: "loom", path: saved };
    return { source: required ? "required" : "run" };
  }
  async function inspectLoom<T extends StartRunInput["loom"]>(
    loom: T,
    bound: BoundLoom,
    entryId?: string,
    requestedWorkDir?: string,
    effort?: RunEffort,
  ) {
    const selected =
      entryId !== undefined || bound.entries.length === 1 || effort
        ? selectEntry(bound, entryId)
        : undefined;
    const metadata = {
      entries: bound.entries.map(
        ({ entryId, name, description, references, definition, output }) => ({
          entryId,
          ...(name && { name }),
          ...(description !== undefined && { description }),
          entryKind: references.entry.kind,
          input: definition.input,
          requiredPurposes: definition.requiredPurposes,
          ...(definition.steps && { steps: definition.steps }),
          ...(definition.result && { result: definition.result }),
          output,
        }),
      ),
      ...(selected && {
        entryId: selected.entryId,
        entryKind: selected.references.entry.kind,
        input: selected.definition.input,
      }),
      requiredPurposes:
        selected?.definition.requiredPurposes ?? bound.requiredPurposes,
    };
    const pinned = await builds.pin(loom, bound);
    const { name, description, requireWorkDir, permissions } = bound.manifest;
    const { fileOperations, defaultEntry } = bound.manifest;
    const preview = {
      loom: pinned.loom,
      ...metadata,
      ...(defaultEntry && { defaultEntry }),
      ...(fileOperations && { fileOperations }),
      name,
      ...(description === undefined ? {} : { description }),
      requireWorkDir,
      permissions,
    };
    if (loom.source === "local-build" && bound.manifest.usage === "project") {
      pinned.check();
      return {
        ...preview,
        usage: "project" as const,
        effectiveModels: {},
        missingPurposes: [],
        workDir: { source: "required" as const },
      };
    }
    const { missingPurposes, effectiveModels, effortPlan, workDir } =
      await settingsFor(loom, bound, selected, effort);
    const paths =
      "projectDir" in loom && loom.projectDir && fileOperations
        ? await checkProjectPaths(loom.projectDir, bound.manifest)
        : undefined;
    const choice = await workDirectoryFor(
      loom,
      requireWorkDir,
      workDir,
      requestedWorkDir,
    );
    const store = await generations.inspect(loom, bound, "preview");
    pinned.check();
    return {
      ...preview,
      ...(paths?.existingPaths.length && {
        existingPaths: paths.existingPaths,
      }),
      ...(store.declared.length || store.applied.length ? { store } : {}),
      missingPurposes,
      ...(effortPlan.length && { effortPlan }),
      effectiveModels,
      workDir: choice,
    };
  }

  async function settingsForExecution(
    loom: RunRecord["loom"],
    bound: BoundLoom,
    selected: BoundEntry,
    effort?: RunEffort,
    nextStep?: StepPath,
    recorded?: RunRecord["executionSettings"],
  ) {
    generations.check(loom, bound);
    const { definition } = selected;
    if (
      nextStep !== undefined &&
      !workflowNodeAt(definition.steps ?? [], nextStep)
    )
      throw new LoomError(
        "load",
        `Workflow Step '${formatStepPath(nextStep)}' is not in this build`,
        {
          details: { step: formatStepPath(nextStep) },
        },
      );
    const settings = await settingsFor(
      loom,
      bound,
      selected,
      effort,
      true,
      recorded,
    );
    if (settings.missingPurposes.length)
      throw missingPurposesError(settings.missingPurposes);
    const invalid = settings.effortPlan.filter((row) => row.issue);
    if (invalid.length)
      throw new LoomError(
        "validation",
        `Unsupported reasoning effort for ${invalid.map((row) => row.step ?? row.modelPurpose).join(", ")}`,
        {
          details: {
            invalid: invalid.map((row) => ({
              target: row.step ?? row.modelPurpose,
              issue: row.issue ?? "unsupported_effort",
              value: row.effective.value ?? null,
              choices: row.choices ?? null,
            })),
          },
          info: "Select a supported effort or use the service default.",
        },
      );
    return settings;
  }

  async function start(
    raw: StartRunInput,
  ): Promise<{ runId: string; requestId: string }> {
    const request = startRunSchema.safeParse(raw);
    if (!request.success)
      throw new LoomError("validation", "Invalid Run request", {
        cause: request.error,
      });
    const {
      loom: selected,
      reasoningEffort,
      input: submitted,
      requestId = randomUUID(),
      inputResources,
      workDir: requestedWorkDir,
      env,
    } = request.data;
    runs.checkRequest(requestId);
    let input: StartRunInput["input"];
    try {
      input = snapshotJsonValue(submitted);
    } catch (cause) {
      throw new LoomError("validation", "Run input must be JSON data", {
        cause,
      });
    }
    const { loom, bound, check } = await bindSelected(
      selected,
      npmLooms,
      data.dataDir,
      builds,
    );
    const projectDir = "projectDir" in loom ? loom.projectDir : undefined;
    const entry = selectEntry(bound, request.data.entryId);
    const entryKind = entry.references.entry.kind;
    if (projectDir) {
      const paths = await checkProjectPaths(projectDir, bound.manifest);
      if (paths.existingPaths.length)
        throw new LoomError(
          "validation",
          `Existing project paths: ${paths.existingPaths.join(", ")}`,
          {
            details: {
              reason: "project-confirmation-required",
              paths: paths.existingPaths,
            },
            info: `Review with intloom project add ${loom.name} --project "${projectDir}" before running.`,
          },
        );
      const project = requireProject(projectDir);
      if (paths.accept(project))
        writeConfig(projectConfigFile(projectDir), project);
      await generations.inspect(loom, bound, "initialize");
    }
    const settings = await settingsForExecution(
      loom,
      bound,
      entry,
      reasoningEffort,
    );
    const choice = await workDirectoryFor(
      loom,
      bound.manifest.requireWorkDir,
      settings.workDir,
      requestedWorkDir,
    );
    if (choice.source === "required")
      throw new LoomError("validation", "This Loom requires a workDir", {
        info: "Choose a working directory.",
      });
    const runId = randomUUID();
    const loomId = loomDataKey(loom);
    const directory = runDirectory(data.dataDir, loomId, runId);
    const workDir =
      choice.source === "loom"
        ? await resolveWorkDirectory(choice.path, data.dataDir)
        : "path" in choice
          ? choice.path
          : directory;
    const at = new Date().toISOString();
    const run: RunRecord = {
      runId,
      loom,
      ...(reasoningEffort && { reasoningEffort }),
      displayName: bound.manifest.name,
      entryId: entry.entryId,
      ...(entry.name && { entryName: entry.name }),
      workDirSource: choice.source,
      input,
      ...(inputResources === undefined ? {} : { inputResources }),
      entryKind,
      ...(entryKind === "workflow" && {
        executionSettings: {
          models: settings.effectiveModels,
          environmentNames: Object.keys(env ?? {}),
        },
      }),
      ...(entry.definition.mapOutput && {
        entryOutput: "pending" as const,
      }),
      owner,
      workDir,
      tempDir: join(directory, "temp"),
      phase: "preparing",
      createdAt: at,
      updatedAt: at,
      processes: [],
      questions: [],
      ...(entryKind === "code" && {
        declaredOutputs: entry.output,
      }),
      files: [],
      cleanupFailures: [],
    };
    generations.check(loom, bound);
    ensureOpen();
    check();
    runs.create(run, requestId, "path" in choice);
    launch(run, bound, settings, env);
    return { runId, requestId };
  }
  function resolveLoom(input: ResolveLoomInput): Promise<ResolvedLoom>;
  function resolveLoom(input: LocalLoomSelection): Promise<ResolvedLocalLoom>;
  function resolveLoom(
    input: ResolveLoomInput | LocalLoomSelection,
  ): Promise<ResolvedLoom | ResolvedLocalLoom>;
  function resolveLoom(
    input: ResolveLoomInput | LocalLoomSelection,
  ): Promise<ResolvedLoom | ResolvedLocalLoom> {
    ensureOpen();
    return (async () => {
      if (input && typeof input === "object" && "directory" in input) {
        try {
          const { directory, entryId, workDir, reasoningEffort, inspectOnly } =
            localSelectionSchema.parse(input);
          const { loom, bound } = await resolveLocal(directory);
          if (bound.manifest.usage === "project") {
            if (!inspectOnly) throw projectSelectionError();
            if (reasoningEffort)
              throw new LoomError(
                "validation",
                "A static project-only Loom preview cannot check reasoning effort",
                {
                  details: { reason: "project-effort-required" },
                  info: "Enable the build and use intloom loom info NAME --project DIR --entry ID to preview reasoning effort.",
                },
              );
          }
          return await inspectLoom(
            loom,
            bound,
            entryId,
            workDir,
            reasoningEffort,
          );
        } catch (cause) {
          if (cause instanceof LoomError) throw cause;
          throw new LoomError("load", "Could not load the local Loom", {
            cause,
            details: { directory: input.directory },
            info: "Select a successfully built Loom directory with its dependencies in place.",
          });
        }
      }
      const request = resolveLoomSchema.safeParse(input);
      if (!request.success)
        throw new LoomError("validation", "Invalid Loom selection", {
          cause: request.error,
        });
      const { name, projectDir, workDir, reasoningEffort } = request.data;
      const { loom, bound } = await npmLooms.bind(
        name,
        projectDir,
        data.dataDir,
        request.data.version,
      );
      try {
        const preview = await inspectLoom(
          loom,
          bound,
          request.data.entryId,
          workDir,
          reasoningEffort,
        );
        if (loom.source === "npm-global") npmLooms.remember(name, bound);
        return {
          ...preview,
          usage: bound.manifest.usage,
        };
      } catch (cause) {
        if (cause instanceof LoomError) throw cause;
        throw new LoomError("load", "Could not inspect the selected Loom", {
          cause,
          details: { name, source: loom.source, directory: loom.directory },
          info:
            loom.source === "project-file"
              ? "Rebuild the project-only Loom and check its dependencies."
              : "Check the installed Loom's modules and dependencies.",
        });
      }
    })();
  }
  async function previewResume({
    runId,
    reasoningEffort,
  }: {
    runId: string;
    reasoningEffort?: RunEffort | null | undefined;
  }) {
    ensureOpen();
    const run = runs.require(runId, "state");
    const reason = resumeReason(run);
    if (
      !reason ||
      (run.interruption && runs.cancellationReason(run) !== undefined)
    )
      throw new LoomError(
        "validation",
        "This Run has no failed Workflow Step to continue",
      );
    const bound = await builds.restore(run.loom);
    generations.check(run.loom, bound);
    const effort =
      reasoningEffort === undefined ? run.reasoningEffort : reasoningEffort;
    const { effortPlan, effectiveModels } = await settingsFor(
      run.loom,
      bound,
      selectEntry(bound, run.entryId),
      effort ?? undefined,
      false,
      reason === "pause" || reason === "answer"
        ? run.executionSettings
        : undefined,
    );
    return {
      ...(effort && { reasoningEffort: effort }),
      effortPlan,
      effectiveModels,
    };
  }
  return { start, resolveLoom, settingsForExecution, previewResume };
}
