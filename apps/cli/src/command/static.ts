import { readFileSync } from "node:fs";
import { messages } from "./messages.ts";
import { cliName } from "./options.ts";
import { writeText } from "./terminal.ts";

export const cliVersion: string = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
).version;

export function showStatic(args: string[]): number | undefined {
  if (args.length > 1) return;
  const [verb] = args;
  if (verb === "--version" || verb === "-V") {
    console.log(cliVersion);
    return 0;
  }
  if (
    verb === undefined ||
    verb === "help" ||
    verb === "-h" ||
    verb === "--help"
  ) {
    writeText(messages.overview({ name: cliName }));
    return 0;
  }
}
