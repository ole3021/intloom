import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { CommandContext } from "@stricli/core";
import { buildCommand } from "@stricli/core";
import { messages as m } from "./messages.ts";
import { argument, cli, flag, json, option, path } from "./options.ts";
import { perform, report } from "./receipt.ts";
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
                action(m.afterInstall, cli(flags, "dev", "check", dir)),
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

export function compile(command: "check" | "build", dev = false) {
  const receipt = dev ? `dev ${command}` : command;
  return buildCommand({
    docs: {
      brief: command === "check" ? m.check : m.build,
    },
    parameters: {
      flags: { json },
      positional: {
        kind: "tuple",
        parameters: [
          {
            ...directory,
            optional: true,
            brief: m.sourceDefault,
          },
        ],
      },
    },
    func(this: CommandContext, flags: Format, directory?: string) {
      const projectDir = directory ?? process.cwd();
      return perform(
        this.process,
        receipt,
        { ...flags, projectDir },
        async () => {
          const compiler = await import("@intloom/compiler");
          const result = await compiler[command](projectDir);
          const previousBuild =
            command === "build" &&
            "issues" in result &&
            existsSync(join(projectDir, "dist", "loom.json"));
          return report(
            { ...flags, mark: "issues" in result ? "failed" : "done" },
            receipt,
            result,
            () => {
              const dir = displayPath(projectDir);
              if ("issues" in result) {
                const action =
                  command === "check" ? m.checkLabel : m.buildLabel;
                const lines = [
                  m.compilerFailed({
                    action,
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
              }
              const warnings = (result.warnings ?? []).flatMap((issue) => [
                `${m.compilerWarning}  ${issue.file ?? ""}  ${issue.code}`,
                `   ${issue.message}`,
                ...(issue.suggestion
                  ? [`   ${m.hint}  ${issue.suggestion}`]
                  : []),
              ]);
              if ("built" in result) {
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
              }
              return [
                `${m.checked}  ${dir}  ${m.distUnchanged}`,
                ...warnings,
                action(m.next, cli(flags, "dev", "build", dir)),
              ];
            },
            "issues" in result ? 1 : 0,
            { projectDir, ...(previousBuild && { previousBuild: true }) },
          );
        },
      );
    },
  });
}
