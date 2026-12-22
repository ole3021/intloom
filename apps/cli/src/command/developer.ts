import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { CommandContext } from "@stricli/core";
import { buildCommand } from "@stricli/core";
import { messages as m } from "./messages.ts";
import { argument, cli, flag, json, option, path } from "./options.ts";
import { perform, report, UsageError } from "./receipt.ts";
import { action, type Line } from "./terminal.ts";

const directory = argument("DIR", m.sourceDir, path);
type Format = { json: boolean };

function displayPath(absolute: string) {
  const local = relative(process.cwd(), absolute);
  if (!local) return ".";
  return local === ".." || local.startsWith("../") ? absolute : `./${local}`;
}

export function init() {
  const command = "dev init";
  return buildCommand({
    docs: {
      brief: m.init,
    },
    parameters: {
      flags: {
        json,
        name: option("PACKAGE", m.nameFlag),
        project: flag(m.initProject),
      },
      positional: {
        kind: "tuple",
        parameters: [{ ...directory, brief: m.sourceDefault, optional: true }],
      },
    },
    func(
      this: CommandContext,
      flags: Format & { name?: string; project: boolean },
      dir?: string,
    ) {
      const projectDir = dir ?? process.cwd();
      return perform(
        this.process,
        command,
        { ...flags, projectDir },
        async () => {
          const { initLoom } = await import("../init.ts");
          const sdk = new URL(
            "../package.json",
            import.meta.resolve("@intloom/loom-sdk"),
          );
          const version = JSON.parse(readFileSync(sdk, "utf8")).version;
          const { name, sdk: dependency } = await initLoom(
            projectDir,
            flags.name,
            version,
            flags.project,
          );
          return report(
            { ...flags, mark: "done" },
            command,
            { name, ...(flags.project && { usage: "project" }) },
            () => {
              const dir = displayPath(projectDir);
              const lines: Line[] = [
                `${m.created}  ${name}  ${dir}`,
                `${m.installNeeded}  @intloom/loom-sdk@${dependency}`,
              ];
              lines.push(
                action(m.afterInstall, cli(flags, "dev", "build", dir)),
              );
              return lines;
            },
            0,
            { projectDir },
          );
        },
      );
    },
  });
}

export function compile(mode: "inspect" | "build") {
  const receipt = `dev ${mode}`;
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
    const projectDir = directory ?? process.cwd();
    return perform(
      this.process,
      receipt,
      { ...flags, projectDir },
      async () => {
        const { entry } = flags;
        if (
          entry &&
          !(
            await import("@intloom/loom-sdk/framework")
          ).entryIdSchema.safeParse(entry).success
        )
          throw new UsageError((t) => t.invalidEntry);
        const compiler = await import("@intloom/compiler");
        const result = await compiler[mode](projectDir);
        if ("issues" in result) {
          const previousBuild =
            !inspect && existsSync(join(projectDir, "dist", "loom.json"));
          return report(
            { ...flags, mark: "failed" },
            receipt,
            result,
            () => {
              const dir = displayPath(projectDir);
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
            { projectDir, ...(previousBuild && { previousBuild: true }) },
          );
        }
        const warnings = (result.warnings ?? []).flatMap((issue) => [
          `${m.compilerWarning}  ${issue.file ?? ""}  ${issue.code}`,
          `   ${issue.message}`,
          ...(issue.suggestion ? [`   ${m.hint}  ${issue.suggestion}`] : []),
        ]);
        if ("passed" in result) {
          const { name, package: pkg, entries } = result.loomJson;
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
            { projectDir },
          );
        }
        return report(
          { ...flags, mark: "done" },
          receipt,
          result,
          () => {
            const output = displayPath(result.outputDir);
            const next =
              result.loomJson.usage === "project"
                ? cli(
                    flags,
                    "project",
                    "add",
                    output,
                    "--project",
                    "PROJECT_DIR",
                  )
                : cli(flags, "run", output);
            return [
              `${m.built}  ${output}  ${result.loomJson.artifact.buildId}`,
              ...warnings,
              action(m.next, next),
            ];
          },
          0,
          { projectDir },
        );
      },
    );
  }
  return inspect
    ? buildCommand({
        docs: { brief: m.devInspect },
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
