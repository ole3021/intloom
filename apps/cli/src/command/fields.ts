import { resolve } from "node:path";
import type { LoomInputDescription as Input } from "@intloom/kernel";
import type { JsonValue } from "@intloom/loom-sdk/framework";
import {
  type Field,
  fieldGroups,
  parseScalar,
  pathInput,
  visibleFields,
} from "../operations/fields.ts";
import { quote } from "../operations/quote.ts";
import { CommandInputError, UsageError } from "./errors.ts";
import { messages as m } from "./messages.ts";
import { loadPrompts } from "./prompts.ts";

type Fields = Record<string, JsonValue>;
function example({ key, kind, choices, paths, enumLabels }: Field, text = m) {
  if (kind === "json") return "--input-file FILE";
  if (paths) {
    if (!paths.array) return `--field ${quote(`${key}=PATH`)}`;
    return key === `${kind}s` ? `--${kind} PATH` : "--input-file FILE";
  }
  const options = kind === "boolean" ? ["true", "false"] : choices;
  const value =
    options[0] ??
    (kind === "integer" ? "INTEGER" : kind === "number" ? "NUMBER" : "TEXT");
  const example =
    key === "prompt" && kind === "string"
      ? `--prompt ${quote(value)}`
      : `--field ${quote(`${key}=${value}`)}`;
  return options.length
    ? `${example}  ${text.values} ${options.map((value) => (enumLabels?.[value] ? `${value} (${enumLabels[value]})` : value)).join(text.listSep)}`
    : example;
}

export function describeInputs(loaded: Parameters<typeof visibleFields>[0]) {
  const { input } = loaded;
  const options = visibleFields(loaded);
  const title = [input.display?.label, input.display?.description]
    .filter(Boolean)
    .join("  ");
  const fields = options.length
    ? options
        .map(
          (fields) =>
            fields
              .map((f) =>
                [
                  f.label ? `${f.label} (${f.key})` : f.key,
                  f.required ? m.required : m.optional,
                  example(f),
                  f.description,
                ]
                  .filter(Boolean)
                  .join("  "),
              )
              .join("\n") || m.noInput,
        )
        .join(`\n${m.or}\n`)
    : m.wholeInput;
  return [title, fields].filter(Boolean).join("\n");
}

export type ShortInput = {
  prompt?: string;
  field?: string[];
  file?: string[];
  folder?: string[];
};

export function collectFields({
  prompt,
  field,
  file,
  folder,
}: ShortInput): Fields {
  const values: Fields = Object.create(null);
  if (prompt !== undefined) values.prompt = prompt;
  if (file?.length) values.files = file;
  if (folder?.length) values.folders = folder;
  for (const pair of field ?? []) {
    const split = pair.indexOf("=");
    if (split < 1) throw new UsageError((t) => t.fieldSyntax);
    const key = pair.slice(0, split);
    if (Object.hasOwn(values, key))
      throw new UsageError((t) => t.duplicateField);
    values[key] = pair.slice(split + 1);
  }
  return values;
}

function scalar(field: Field, raw: string) {
  const value = parseScalar(field, raw);
  if (value !== undefined) return value;
  const { key, kind } = field;
  throw new CommandInputError((t) =>
    kind === "boolean"
      ? t.booleanExpected({ key })
      : kind === "integer"
        ? t.integerExpected({ key })
        : kind === "number"
          ? t.numberExpected({ key })
          : t.scalarExpected({ key, example: example(field, t) }),
  );
}

export async function completeFields(
  input: Input,
  values: Fields,
  prompt: boolean | Awaited<ReturnType<typeof loadPrompts>>,
  signal: AbortSignal,
) {
  const available = fieldGroups(input);
  if (!available.length) return values;
  const supplied = Object.entries(values);
  const matches = available.filter((fields) =>
    supplied.every(([key, raw]) => {
      const field = fields.find((f) => f.key === key);
      return (
        field &&
        (!field.choices.length ||
          typeof raw !== "string" ||
          field.choices.includes(raw))
      );
    }),
  );
  if (!matches.length) throw new CommandInputError((t) => t.noMatchingFields);
  for (const [key, raw] of supplied) {
    const candidates = matches.map((fields) =>
      fields.find((f) => f.key === key),
    );
    const field = candidates[0];
    if (
      !field ||
      candidates.some(
        (f) =>
          f?.kind !== field.kind ||
          f.paths?.array !== field.paths?.array ||
          f.paths?.min !== field.paths?.min ||
          f.paths?.max !== field.paths?.max,
      )
    )
      throw new CommandInputError((t) => t.ambiguousField);
    const limits = field.paths;
    if (limits) {
      if (limits.array !== Array.isArray(raw))
        throw new CommandInputError((t) =>
          t.scalarExpected({ key, example: example(field, t) }),
        );
      const paths =
        typeof raw === "string" && raw.trim()
          ? [resolve(raw)]
          : Array.isArray(raw)
            ? raw.filter((item): item is string => typeof item === "string")
            : [];
      const value = pathInput(field, paths);
      if (value === undefined)
        throw new CommandInputError((t) =>
          t.pathCount({
            key,
            min: limits.min,
            max: limits.max,
          }),
        );
      values[key] = value;
    } else if (typeof raw === "string") values[key] = scalar(field, raw);
    else
      throw new CommandInputError((t) =>
        t.noPaths({ key, example: example(field, t) }),
      );
  }
  const missing = matches.map((fields) =>
    fields.filter((f) => f.required && !Object.hasOwn(values, f.key)),
  );
  if (!prompt || missing.some((fields) => !fields.length)) return values;
  if (missing.some((fields) => fields.some((f) => f.kind === "json")))
    throw new CommandInputError((t) => t.complexInput);
  const ask = prompt === true ? await loadPrompts("run", signal) : prompt;
  const branch =
    missing.length === 1
      ? missing[0]
      : await ask.one(
          m.inputMode,
          missing.map((fields) => ({
            label: fields
              .map((f) => f.label || f.description || f.key)
              .join(" + "),
            value: fields,
          })),
        );
  for (const f of branch ?? []) {
    const label = [f.label ?? f.key, f.description].filter(Boolean).join("  ");
    if (f.choices.length) {
      values[f.key] = await ask.one(
        label,
        f.choices.map((value) => ({
          label: f.enumLabels?.[value] ?? value,
          value,
        })),
      );
    } else if (f.kind === "boolean") {
      values[f.key] = await ask.one(label, [
        { label: m.yes, value: true },
        { label: m.no, value: false },
      ]);
    } else if (f.kind === "file" || f.kind === "folder") {
      const directory = f.kind === "folder";
      const paths = [];
      do {
        const path = await ask.path(
          f.description
            ? label
            : `${label}  ${directory ? m.selectDirectory : m.selectFile}`,
          directory,
        );
        paths.push(resolve(path));
      } while (paths.length < (f.paths?.min ?? 1));
      values[f.key] = f.paths?.array ? paths : (paths[0] as string);
    } else {
      const hint =
        f.kind === "integer"
          ? m.typeInteger
          : f.kind === "number"
            ? m.typeNumber
            : m.typeText;
      values[f.key] = await ask.text(label, f.placeholder ?? hint, (value) =>
        scalar(f, value),
      );
    }
  }
  return values;
}
