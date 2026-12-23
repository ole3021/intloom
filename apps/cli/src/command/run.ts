import { randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import type { CommandContext } from "@stricli/core";
import { buildCommand } from "@stricli/core";
import { readJsonInput } from "../input.ts";
import { environment, submitRun } from "../operations/submit.ts";
import { entryLabel, hasEntry } from "../operations/entries.ts";
import { loomTarget, packageTarget } from "../selection.ts";
import { type EffortFlags, effortOptions, runEffort } from "./effort.ts";
import { clientFor } from "./client.ts";
import { collectFields, completeFields, type ShortInput } from "./fields.ts";
import { installedName } from "./looms.ts";
import { messages as m } from "./messages.ts";
import {
  argument,
  type Common,
  cli,
  common,
  entry,
  env,
  flag,
  globalModulesDir,
  inputFile,
  option,
  path,
  project,
  requestId,
  workDir,
} from "./options.ts";
import { canPrompt, loadPrompts } from "./prompts.ts";
import { type Format, perform, report, UsageError } from "./receipt.ts";
import { action } from "./terminal.ts";

type RunFlags = Common &
  EffortFlags &
  ShortInput & {
    package?: string;
    source?: string;
    wait: boolean;
    entry?: string;
    requestId?: string;
    project?: string;
    input?: string;
    inputFile?: string;
    attachFile?: string[];
    attachDir?: string[];
    workDir?: string;
    env?: string[];
    globalModulesDir?: string;
  };

export function runCommand(
  waitFor: (
    flags: Common,
    runId: string,
    signal: AbortSignal,
    requestId?: string,
  ) => Promise<number>,
) {
  return buildCommand({
    docs: {
      brief: m.run,
      customUsage: [
        "TARGET [--entry ID] [options]",
        "--source DIR [--project DIR] [--wait]",
        "./dist --field nickname=Ada",
        "./dist --input-file input.json --json",
        "--package NAME [--project DIR] [--entry ID] --prompt TEXT",
      ],
      fullDescription: [m.targetOverview, m.inputOverview, m.runOverview].join(
        "\n",
      ),
    },
    parameters: {
      flags: {
        ...common,
        ...effortOptions,
        entry,
        package: option("NAME", m.packageFlag),
        source: option("DIR", m.sourceDir, path),
        wait: flag(m.wait),
        requestId: option("UUID", m.requestIdFlag, requestId),
        project,
        prompt: option("TEXT", m.prompt, (value) => value),
        field: {
          ...option("KEY=VALUE", m.field),
          variadic: true,
        },
        file: {
          ...option("PATH", m.fileFlag, path),
          variadic: true,
        },
        folder: {
          ...option("DIR", m.folderFlag, path),
          variadic: true,
        },
        input: option("JSON", m.inputFlag),
        inputFile,
        attachFile: {
          ...option("PATH", m.attachFile, path),
          variadic: true,
        },
        attachDir: {
          ...option("DIR", m.attachDir, path),
          variadic: true,
        },
        workDir,
        env,
        globalModulesDir,
      },
      positional: {
        kind: "tuple",
        parameters: [
          {
            ...argument("TARGET", m.target),
            optional: true,
          },
        ],
      },
    },
    func(this: CommandContext, flags: RunFlags, target?: string) {
      const format: Format = { ...flags };
      return perform(this.process, "run", format, async (signal) => {
        if (
          [target, flags.package, flags.source].filter(
            (value) => value !== undefined,
          ).length !== 1
        )
          throw new UsageError((t) => t.targetConflict);
        if (flags.project && !flags.package && !flags.source)
          throw new UsageError((t) => t.projectNeedsPackage);
        if (flags.project && flags.workDir)
          throw new UsageError((t) => t.projectWorkDir);
        if (flags.input !== undefined && flags.inputFile !== undefined)
          throw new UsageError((t) => t.inputConflict);
        const fields = collectFields(flags);
        const whole =
          flags.input !== undefined || flags.inputFile !== undefined;
        if (whole && Object.keys(fields).length)
          throw new UsageError((t) => t.fieldConflict);
        const effort = await runEffort(flags);
        const built = flags.source
          ? await (await import("@intloom/compiler")).build(flags.source)
          : undefined;
        if (built && !built.built) {
          return report(
            { ...flags, mark: "failed" },
            "run",
            built,
            () =>
              built.issues.map(
                (issue) =>
                  `${issue.file ?? "loom.yaml"}  ${issue.code}  ${issue.message}`,
              ),
            1,
          );
        }
        if (built && (built.manifest.usage === "project") !== !!flags.project)
          throw new UsageError((t) => t.sourceBinding);
        const selection = built
          ? flags.project
            ? { name: built.manifest.package.name }
            : { directory: built.outputDir }
          : target
            ? await loomTarget(target, process.cwd())
            : flags.project
              ? { name: await installedName(flags.package ?? "") }
              : await packageTarget(flags.package ?? "");
        if ("directory" in selection && flags.globalModulesDir)
          throw new UsageError((t) => t.npmOnly);
        const runEnv = environment(flags.env);
        const raw = whole
          ? await readJsonInput(
              flags.input,
              flags.inputFile,
              process.stdin,
              signal,
            )
          : undefined;
        const client = await clientFor(flags, signal);
        if (built && flags.project) {
          const { config, projectDir } = await client.call(
            "project",
            { action: "status", projectDir: flags.project },
            signal,
          );
          const binding = config.looms[built.manifest.package.name];
          if (
            !binding?.startsWith("file:") ||
            (await realpath(resolve(projectDir, binding.slice(5)))) !==
              (await realpath(built.outputDir))
          )
            throw new UsageError((t) => t.sourceBinding);
        }
        const load = (entryId?: string) =>
          target && "name" in selection
            ? client.call(
                "acquireLoom",
                { ...selection, ...(entryId && { entryId, ...effort }) },
                signal,
              )
            : client.call(
                "resolveLoom",
                {
                  ...selection,
                  ...(entryId && { entryId, ...effort }),
                  ...(flags.project && { projectDir: flags.project }),
                },
                signal,
              );
        let selected = await load(flags.entry);
        let prompt: Awaited<ReturnType<typeof loadPrompts>> | undefined;
        if (!hasEntry(selected) && selected.entries) {
          const entries = selected.entries.map((item) => item.entryId);
          if (!canPrompt(flags) || process.env.TERM === "dumb")
            throw new UsageError(
              (t) => `${t.requireEntry} ${entries.join(t.listSep)}`,
              { reason: "entry-required", entries },
            );
          prompt = await loadPrompts("run", signal);
          const choice = await prompt.one(
            m.chooseEntry,
            selected.entries.map((item) => ({
              label: [entryLabel(item), item.entryKind, item.description]
                .filter(Boolean)
                .join("  "),
              value: item.entryId,
            })),
          );
          selected = await load(choice);
        } else if (!flags.entry && effort.reasoningEffort)
          selected = await load(selected.entryId);
        if (!hasEntry(selected)) throw new Error(m.requireEntry);
        const { loom, effectiveModels } = selected;
        if (
          built &&
          (loom.buildId !== built.manifest.artifact.buildId ||
            loom.directory !== (await realpath(built.outputDir)))
        )
          throw new UsageError((t) => t.sourceBinding);
        // Admission refreshes account visibility for every entry.
        const missingPurposes = selected.missingPurposes.filter(
          (purpose) => !effectiveModels[purpose]?.catalogStatus,
        );
        if (!flags.json && missingPurposes.length) {
          const scope = flags.project ? ["--project", flags.project] : [];
          const target =
            loom.source === "local-build"
              ? loom.directory
              : "version" in selection && selection.version
                ? `${loom.name}@${loom.version}`
                : loom.name;
          return report(
            flags,
            "run",
            undefined,
            () => [
              `run  ${m.missingModelConfig}  ${missingPurposes.join(m.listSep)}`,
              action(
                m.configure,
                cli(
                  flags,
                  "config",
                  "show",
                  "--effective",
                  "--loom",
                  target,
                  ...scope,
                ),
              ),
            ],
            1,
          );
        }
        if (
          !flags.json &&
          selected.workDir.source === "required" &&
          !flags.workDir
        )
          throw new Error(m.needsWorkDir);
        const input =
          raw !== undefined
            ? raw
            : await completeFields(
                selected.input,
                fields,
                prompt ?? canPrompt(flags),
                signal,
              );
        const resources = {
          ...(flags.attachFile?.length && { files: flags.attachFile }),
          ...(flags.attachDir?.length && { folders: flags.attachDir }),
        };
        format.submissionId = flags.requestId ?? randomUUID();
        const { runId, requestId } = await submitRun(
          client,
          {
            loom,
            entryId: selected.entryId,
            requestId: format.submissionId,
            input,
            ...runEnv,
            ...effort,
            ...(Object.keys(resources).length && { inputResources: resources }),
            ...(flags.workDir && { workDir: flags.workDir }),
          },
          signal,
        );
        if (flags.wait) return waitFor(flags, runId, signal, requestId);
        return report(
          flags,
          "run",
          undefined,
          () => [
            `${m.accepted}  ${loom.name}@${loom.version}${selected.entries ? `  ${selected.entryId}` : ""}  ${runId}`,
            `${m.requestIdLabel}  ${requestId}`,
            ...(selected.effortPlan ?? []).flatMap((entry) =>
              entry.warning && !entry.catalogStatus
                ? [
                    `${m.modelWarning}  ${entry.step ?? entry.modelPurpose}  ${m.effort[entry.warning]}`,
                  ]
                : [],
            ),
            action(m.next, cli(flags, "state", runId)),
          ],
          0,
          {
            runId,
            requestId,
            ...(selected.entries && { entryId: selected.entryId }),
          },
        );
      });
    },
  });
}
