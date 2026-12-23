import { resolve } from "node:path";
import type { JsonValue } from "@intloom/loom-sdk/framework";
import { InputError, parseJsonInput } from "../../input.ts";
import { describeError } from "../../i18n/common.ts";
import {
  visibleFields,
  pathInput,
  parseScalar,
  type Field,
} from "../../operations/fields.ts";
import type { RunRequest } from "../../operations/workspace.ts";
import type { SelectedLoom } from "../../operations/entries.ts";
import { t } from "../ui/messages.ts";
import type { Creation } from "../navigation.ts";

export interface Draft {
  id: string;
  loaded: SelectedLoom;
  source: string | undefined;
  branch: number;
  values: Map<string, string>;
  error: string;
  unknown: boolean;
  reasoningEffort?: RunRequest["reasoningEffort"];
}
export function createDraft(loaded: SelectedLoom, previous?: Creation): Draft {
  const source = previous?.runId;
  const id = JSON.stringify([loaded.loom, loaded.entryId, source]);
  const values = new Map<string, string>();
  if (previous) {
    values.set("json", JSON.stringify(previous.input, null, 2));
    if (previous.workDirSource === "request")
      values.set("workDir", previous.workDir);
    if (loaded.entryKind !== "agent") {
      if (previous.inputResources?.files)
        values.set("files", previous.inputResources.files.join("\n"));
      if (previous.inputResources?.folders)
        values.set("folders", previous.inputResources.folders.join("\n"));
    }
  }
  return {
    id,
    loaded,
    source,
    branch: previous ? visibleFields(loaded).length : 0,
    values,
    error: "",
    unknown: false,
  };
}
export function paths(value: string) {
  return value
    .split(/\r?\n/)
    .map((path) => path.trim())
    .filter(Boolean)
    .map((path) => resolve(path));
}
export function envNames(value: string) {
  return [...new Set(value.split(/[,\s]+/u).filter(Boolean))];
}
export function inputError(error: unknown) {
  if (error instanceof SyntaxError) return t.jsonHint;
  if (error instanceof InputError)
    return error.reason === "missingEnv"
      ? `${t.missingEnv} ${error.field}`
      : t.envHint;
  return describeError(error);
}
export function noInput(loaded: SelectedLoom) {
  const groups = visibleFields(loaded);
  return groups.length === 1 && groups[0]?.length === 0;
}
export function canStart(loaded: SelectedLoom) {
  return (
    noInput(loaded) &&
    !loaded.effortPlan?.length &&
    !loaded.missingPurposes.length &&
    loaded.workDir.source !== "required"
  );
}
function parse(field: Field, value: string): JsonValue {
  switch (field.kind) {
    case "file":
    case "folder": {
      const result = pathInput(field, paths(value));
      if (result === undefined)
        throw new Error(
          `${t.invalid} ${field.key} (${field.paths?.min}–${field.paths?.max})`,
        );
      return result;
    }
    case "json":
      return parseJsonInput(value);
    default: {
      const parsed = parseScalar(field, value);
      if (
        parsed === undefined ||
        (field.choices.length && !field.choices.includes(value))
      )
        throw new Error(`${t.invalid} ${field.key} (${field.kind})`);
      return parsed;
    }
  }
}
export function requestFor({
  loaded,
  branch,
  values,
  reasoningEffort,
}: Draft): RunRequest {
  const fields = visibleFields(loaded)[branch];
  let input: JsonValue;
  if (fields) {
    const obj: Record<string, JsonValue> = Object.create(null);
    for (const field of fields) {
      const value = values.get(`${branch}.${field.key}`);
      if (!value) {
        if (field.required) throw new Error(`${t.required}  ${field.key}`);
        continue;
      }
      obj[field.key] = parse(field, value);
    }
    input = obj;
  } else input = parseJsonInput(values.get("json") ?? "");
  const workDir =
    loaded.workDir.source !== "project" && values.get("workDir")?.trim();
  if (!workDir && loaded.workDir.source === "required")
    throw new Error(`${t.required}  ${t.workDir}`);
  const files = paths(values.get("files") ?? "");
  const folders = paths(values.get("folders") ?? "");
  const inputResources = {
    ...(files.length > 0 && { files }),
    ...(folders.length > 0 && { folders }),
  };
  return {
    input,
    envNames: envNames(values.get("env") ?? ""),
    ...(reasoningEffort && { reasoningEffort }),
    ...(workDir && { workDir: resolve(workDir) }),
    ...(files.length + folders.length > 0 && { inputResources }),
  };
}
