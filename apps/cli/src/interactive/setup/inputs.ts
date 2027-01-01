import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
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
  cursor?: string;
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
  const groups = visibleFields(loaded);
  const draft: Draft = {
    id,
    loaded,
    source,
    branch: previous ? groups.length : 0,
    values,
    error: "",
    unknown: false,
  };
  const input = previous?.input;
  if (input && typeof input === "object" && !Array.isArray(input)) {
    // Only prefer a form if it can reproduce the exact original business value.
    const matches = groups.flatMap((fields, branch) => {
      const candidate = new Map(values);
      for (const [key, value] of Object.entries(input)) {
        const field = fields.find((item) => item.key === key);
        if (!field) return [];
        const raw =
          field.paths &&
          Array.isArray(value) &&
          value.every((item) => typeof item === "string")
            ? value.join("\n")
            : field.kind !== "json" && typeof value === "string"
              ? value
              : JSON.stringify(value, null, 2);
        candidate.set(`${branch}.${field.key}`, raw);
      }
      try {
        const request = requestFor({ ...draft, branch, values: candidate });
        if (isDeepStrictEqual(input, request.input, { skipPrototype: true }))
          return [{ branch, values: candidate }];
      } catch (error) {
        if (!(error instanceof DraftInputError)) throw error;
      }
      return [];
    });
    if (matches.length === 1 && matches[0]) return { ...draft, ...matches[0] };
  }
  return draft;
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
export class DraftInputError extends Error {
  readonly control: string;
  constructor(control: string, message: string, cause?: unknown) {
    super(message, { cause });
    this.control = control;
  }
}

export function inputError(error: unknown) {
  if (error instanceof DraftInputError) return error.message;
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
function jsonInput(id: string, value: string) {
  try {
    return parseJsonInput(value);
  } catch (error) {
    if (error instanceof SyntaxError)
      throw new DraftInputError(id, t.jsonHint, error);
    throw error;
  }
}
function parse(id: string, field: Field, value: string): JsonValue {
  switch (field.kind) {
    case "file":
    case "folder": {
      const result = pathInput(field, paths(value));
      if (result === undefined)
        throw new DraftInputError(
          id,
          `${t.invalid} ${field.key} (${field.paths?.min}–${field.paths?.max})`,
        );
      return result;
    }
    case "json":
      return jsonInput(id, value);
    default: {
      const parsed = parseScalar(field, value);
      if (
        parsed === undefined ||
        (field.choices.length && !field.choices.includes(value))
      )
        throw new DraftInputError(
          id,
          `${field.label ?? field.key} · ${t.fieldHints[field.kind]}`,
        );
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
      const id = `${branch}.${field.key}`;
      const value = values.get(id);
      if (value === undefined || (!value && !field.choices.length)) {
        if (field.required)
          throw new DraftInputError(
            id,
            `${t.required}  ${field.label ?? field.key}`,
          );
        continue;
      }
      obj[field.key] = parse(id, field, value);
    }
    input = obj;
  } else input = jsonInput("json", values.get("json") ?? "");
  const workDir =
    loaded.workDir.source !== "project" && values.get("workDir")?.trim();
  if (!workDir && loaded.workDir.source === "required")
    throw new DraftInputError("workDir", `${t.required}  ${t.workDir}`);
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
