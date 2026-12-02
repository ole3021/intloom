#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { build, check } from "@intloom/compiler";

const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };
const name = process.env.INTLOOM_CLI_NAME ?? "intloom";
const args = process.argv.slice(2);

if (args.length === 1 && args[0] === "--version") {
  console.log(version);
} else if (
  args.length === 0 ||
  (args.length === 1 && (args[0] === "--help" || args[0] === "-h"))
) {
  console.log(`${name} ${version} — Loom authoring

Usage: ${name} <check | build> [directory]

  check        Validate a Loom without changing dist/
  build        Check and build a distributable package in dist/
  --help       Show this help
  --version    Show the package version

Build output can be installed as an npm package.`);
} else if (args[0] === "check" || args[0] === "build") {
  const [command, directory = "."] = args;
  if (args.length > 2 || directory.startsWith("-")) {
    console.error(`Usage: ${name} ${command} [directory]`);
    process.exitCode = 2;
  } else {
    const projectDir = resolve(directory);
    const result =
      command === "check" ? await check(projectDir) : await build(projectDir);
    if ("issues" in result) {
      for (const issue of result.issues) {
        const location = [issue.file, issue.line, issue.column]
          .filter((value) => value !== undefined)
          .join(":");
        const path = issue.path?.length ? ` (${issue.path.join(".")})` : "";
        console.error(
          `${location ? `${location}: ` : ""}${issue.code}${path}: ${issue.message}`,
        );
        if (issue.suggestion) console.error(`Hint: ${issue.suggestion}`);
      }
      process.exitCode = 1;
    } else {
      console.log(
        "built" in result
          ? `Built ${result.outputDir}`
          : `Checked ${projectDir}`,
      );
    }
  }
} else {
  console.error(
    `Unsupported command. Run ${name} --help for available options.`,
  );
  process.exitCode = 2;
}
