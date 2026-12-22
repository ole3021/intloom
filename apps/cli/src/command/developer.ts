import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { LoomUsage } from "@intloom/loom-sdk/framework";
import type { CommandContext } from "@stricli/core";
import { buildCommand } from "@stricli/core";
import { messages as m } from "./messages.ts";
import { argument, cli, flag, json, option, path } from "./options.ts";
import { perform, report, UsageError } from "./receipt.ts";
import { action } from "./terminal.ts";

const directory = argument("DIR", m.sourceDir, path);
type Format = { json: boolean };
type Group = "loom" | "dev";

export function sourceCommands(group: Group) {
  return {
    init: init(group),
    inspect: compile(group, "inspect"),
    build: compile(group, "build"),
  };
}

function displayPath(absolute: string) {
  const local = relative(process.cwd(), absolute);
  if (!local) return ".";
  return local === ".." || local.startsWith("../") ? absolute : `./${local}`;
}

function init(group: Group) {
  const command = `${group} init`;
  const docs = { brief: m.init };
  const flags = { json, name: option("PACKAGE", m.nameFlag) };
  const positional = {
    kind: "tuple",
    parameters: [{ ...directory, brief: m.sourceDefault, optional: true }],
  } as const;
  function run(
    this: CommandContext,
    flags: Format & { name?: string; usage?: LoomUsage },
    dir?: string,
  ) {
    const sourceDir = dir ?? process.cwd();
    const { usage } = flags;
    return perform(this.process, command, { ...flags, sourceDir }, async () => {
      const { initLoom } = await import("../init.ts");
      const sdk = new URL(
        "../package.json",
        import.meta.resolve("@intloom/loom-sdk"),
      );
      const version = JSON.parse(readFileSync(sdk, "utf8")).version;
      const { name, sdk: dependency } = await initLoom(
        sourceDir,
        flags.name,
        version,
        usage,
      );
      return report(
        { ...flags, mark: "done" },
        command,
        { name, ...(usage === "project" && { usage }) },
        () => {
          const dir = displayPath(sourceDir);
          return [
            `${m.created}  ${name}  ${dir}`,
            `${m.installNeeded}  @intloom/loom-sdk@${dependency}`,
            action(m.afterInstall, cli(flags, "loom", "build", dir)),
          ];
        },
        0,
        { sourceDir },
      );
    });
  }
  if (group === "dev")
    return buildCommand({
      docs,
      parameters: {
        flags: { ...flags, project: flag(m.initProject) },
        positional,
      },
      func(
        this: CommandContext,
        flags: Format & { name?: string; project: boolean },
        dir?: string,
      ) {
        return run.call(
          this,
          { ...flags, usage: flags.project ? "project" : "standalone" },
          dir,
        );
      },
    });
  return buildCommand({
    docs,
    parameters: {
      flags: {
        ...flags,
        usage: {
          kind: "enum",
          optional: true,
          values: ["standalone", "project"],
          brief: m.loomUsage,
        },
      },
      positional,
    },
    func: run,
  });
}

function compile(group: Group, mode: "inspect" | "build") {
  const receipt = `${group} ${mode}`;
  const inspect = mode === "inspect";
  const positional = {
    kind: "tuple",
    parameters: [{ ...directory, optional: true, brief: m.sourceDefault }],
  } as const;
  function run(
    this: CommandContext,
    flags: Format & { entry?: string },
    directory?: string,
  ) {
    const sourceDir = directory ?? process.cwd();
    return perform(this.process, receipt, { ...flags, sourceDir }, async () => {
      const { entry } = flags;
      if (
        entry &&
        !(await import("@intloom/loom-sdk/framework")).entryIdSchema.safeParse(
          entry,
        ).success
      )
        throw new UsageError((t) => t.invalidEntry);
      const compiler = await import("@intloom/compiler");
      const result = await compiler[mode](sourceDir);
      if ("issues" in result) {
        const previousBuild =
          !inspect && existsSync(join(sourceDir, "dist", "loom.json"));
        return report(
          { ...flags, mark: "failed" },
          receipt,
          result,
          () => {
            const dir = displayPath(sourceDir);
            const lines = [
              m.compilerFailed({
                action: inspect ? m.inspectLabel : m.buildLabel,
                count: result.issues.length,
                dir,
              }),
            ];
            if (previousBuild) lines.push(m.previousBuild);
            for (const [index, issue] of result.issues.entries()) {
              const location = [issue.file, issue.line, issue.column]
                .filter((v) => v !== undefined)
                .join(":");
              const title = [location, issue.path?.join("."), issue.code]
                .filter(Boolean)
                .join("  ");
              lines.push(`\n${index + 1}. ${title}`, `   ${issue.message}`);
              if (issue.suggestion)
                lines.push(`   ${m.hint}  ${issue.suggestion}`);
            }
            return lines;
          },
          1,
          { sourceDir, ...(previousBuild && { previousBuild: true }) },
        );
      }
      const warnings = (result.warnings ?? []).flatMap((issue) => [
        `${m.compilerWarning}  ${issue.file ?? ""}  ${issue.code}`,
        `   ${issue.message}`,
        ...(issue.suggestion ? [`   ${m.hint}  ${issue.suggestion}`] : []),
      ]);
      if ("passed" in result) {
        const { name, package: pkg, entries } = result.manifest;
        const selected =
          entry && Object.hasOwn(entries, entry) ? entries[entry] : undefined;
        if (entry && !selected) {
          const ids = Object.keys(entries);
          throw new UsageError(
            (t) => `${t.requireEntry} ${ids.join(t.listSep)}`,
            {
              reason: "unknown-entry",
              entries: ids,
            },
          );
        }
        const preview = {
          passed: true,
          name,
          package: pkg,
          entries: entry && selected ? { [entry]: selected } : entries,
          warnings: result.warnings,
        };
        const { inspectionText } = await import("./inspection.ts");
        return report(
          flags,
          receipt,
          preview,
          () => [...inspectionText(preview), ...warnings],
          0,
          { sourceDir },
        );
      }
      return report(
        { ...flags, mark: "done" },
        receipt,
        result,
        () => {
          const output = displayPath(result.outputDir);
          const next =
            result.manifest.usage === "project"
              ? cli(flags, "project", "add", output, "--project", "PROJECT_DIR")
              : cli(flags, "run", output);
          return [
            `${m.built}  ${output}  ${result.manifest.artifact.buildId}`,
            ...warnings,
            action(m.next, next),
          ];
        },
        0,
        { sourceDir },
      );
    });
  }
  return inspect
    ? buildCommand({
        docs: { brief: m.loomInspect },
        parameters: {
          flags: { json, entry: option("ID", m.filterEntry) },
          positional,
        },
        func: run,
      })
    : buildCommand({
        docs: { brief: m.build },
        parameters: { flags: { json }, positional },
        func(this: CommandContext, flags: Format, dir?: string) {
          return run.call(this, flags, dir);
        },
      });
}
