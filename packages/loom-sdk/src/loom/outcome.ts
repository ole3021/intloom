import { z } from "zod";
import type { JsonData, JsonValue } from "../json.ts";

const format = "intloom.loom-outcome/v1";
const text = z.string().regex(/\S/u);
const item = z.strictObject({ label: text, text, path: text.exactOptional() });
const fields = {
  format: z.literal(format),
  summary: text,
  items: z.array(item).readonly().exactOptional(),
};
const wire = z.object({
  ...fields,
  items: z.array(item.strip()).exactOptional(),
  data: z.json().exactOptional(),
});

export function outcomeSchema(): z.ZodObject<typeof fields, z.core.$strict>;
export function outcomeSchema<S extends z.ZodType>(
  data: S,
): z.ZodObject<typeof fields & { data: S }, z.core.$strict>;
export function outcomeSchema(data?: z.ZodType) {
  return data ? z.strictObject({ ...fields, data }) : z.strictObject(fields);
}

export type LoomOutcomeItem = Readonly<z.infer<typeof item>>;
export type LoomOutcomeContent<Data = JsonValue> = {
  readonly summary: string;
  readonly items?: readonly LoomOutcomeItem[];
  readonly data?: Data;
};
export type LoomOutcome<Data = JsonValue> = LoomOutcomeContent<Data> & {
  readonly format: typeof format;
};

export function outcome<Data>(
  content: LoomOutcomeContent<Data> & { readonly data: Data & JsonData<Data> },
): LoomOutcome<Data> & { readonly data: Data };
export function outcome<Data = never>(
  content: LoomOutcomeContent<Data> & { readonly data?: Data & JsonData<Data> },
): LoomOutcome<Data>;
export function outcome<Data>(
  content: LoomOutcomeContent<Data>,
): LoomOutcome<Data> {
  return { ...content, format };
}

export function readLoomOutcome(value: unknown): LoomOutcome | undefined {
  const result = wire.safeParse(value);
  return result.success ? result.data : undefined;
}
