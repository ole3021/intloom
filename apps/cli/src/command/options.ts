import { resolve } from "node:path";
import { commandLine } from "../operations/quote.ts";
import { isUuid } from "../route.ts";
import { messages as m } from "./messages.ts";

export { cliName } from "../operations/quote.ts";
export type Common = { json: boolean; dataDir?: string };

export function cli(flags: Common, ...args: string[]) {
  return commandLine(flags.dataDir, ...args);
}

export function text(input: string) {
  if (!input.length) throw new Error(m.nonempty);
  return input;
}
// Callers own request IDs. Kernel-generated Run, question and Execution IDs are lowercase.
export function requestId(input: string) {
  if (!isUuid(input)) throw new Error(m.uuid);
  return input;
}
export function id(input: string) {
  return requestId(input).toLowerCase();
}
export function positiveInteger(input: string) {
  if (!/^\d+$/.test(input) || !Number.isSafeInteger(+input) || +input < 1)
    throw new Error(m.positiveInteger);
  return Number(input);
}
export function flag(brief: string) {
  return {
    kind: "boolean",
    brief,
    withNegated: false,
    default: false,
  } as const;
}
export function option(placeholder: string, brief: string, parse = text) {
  return {
    kind: "parsed",
    optional: true,
    placeholder,
    brief: `${placeholder}  ${brief}`,
    parse,
  } as const;
}
export function path(input: string) {
  return resolve(text(input));
}
export function argument(placeholder: string, brief: string, parse = text) {
  return { placeholder, brief, parse };
}

export const json = flag(m.showJson);
export const common = {
  json,
  dataDir: option("DIR", m.dataDir, path),
};
export const project = option("DIR", m.projectDir, path);
export const entry = option("ID", m.entryFlag);
export const providerType = argument("TYPE", m.providerType);
export const providerInstance = argument("INSTANCE", m.providerInstance);
export const workDir = option("DIR", m.workDirFlag, path);
export const inputFile = option("FILE", m.inputFile);
export const globalModulesDir = option("DIR", m.globalModulesDir, path);
export const env = {
  ...option("NAME", m.envFlag),
  variadic: true,
} as const;
export const force = flag(m.forceFlag);
export const runId = argument("RUN_ID", m.runId, id);
export const oneRun = { kind: "tuple", parameters: [runId] } as const;
