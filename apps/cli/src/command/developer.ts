import { readFileSync } from "node:fs";
import { basename, relative } from "node:path";
import type { CommandContext } from "@stricli/core";
import { buildCommand } from "@stricli/core";
import { messages as m } from "./messages.ts";
import { argument, cli, json, option, path } from "./options.ts";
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
      },
      positional: { kind: "tuple", parameters: [directory] },
    },
    func(
      this: CommandContext,
      flags: Format & { name?: string },
      projectDir: string,
    ) {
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
          const name = flags.name ?? basename(projectDir);
          const version = JSON.parse(readFileSync(sdk, "utf8")).version;
          await initLoom(projectDir, name, version);
          return report(
            { ...flags, mark: "done" },
            command,
            { name },
            () => {
              const dir = displayPath(projectDir);
              const lines: Line[] = [
                `${m.created}  ${name}  ${dir}`,
                `${m.installNeeded}  @intloom/loom-sdk@${version}`,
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
                    ? m.enableProject
                    : cli(flags, "run", output);
                return [
                  `${m.built}  ${output}`,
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
            { projectDir },
          );
        },
      );
    },
  });
}
