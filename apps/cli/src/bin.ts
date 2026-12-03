#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { runCommand } from "./command.ts";

const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };
const name = process.env.INTLOOM_CLI_NAME ?? "intloom";
process.exitCode = await runCommand(process.argv.slice(2), {
  name,
  version,
  cwd: process.cwd(),
  stdout: (text) => console.log(text),
  stderr: (text) => console.error(text),
  prompt: (text) => {
    process.stderr.write(text);
  },
  loadCompiler: () => import("@intloom/compiler"),
  loadRuntime: () => import("./run.ts"),
});
