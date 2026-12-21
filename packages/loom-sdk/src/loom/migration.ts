import { z } from "zod";
import type { KeyValueStorage } from "../tools/store.ts";

export interface Migration {
  readonly up: (this: void, store: KeyValueStorage) => void | Promise<void>;
  readonly validate?: (
    this: void,
    store: Pick<KeyValueStorage, "get" | "list">,
  ) => boolean | Promise<boolean>;
}

export const migrationSchema = z.strictObject({
  kind: z.literal("migration"),
  up: z.custom<Migration["up"]>((fn) => typeof fn === "function"),
  validate: z
    .custom<NonNullable<Migration["validate"]>>(
      (fn) => typeof fn === "function",
    )
    .optional(),
});
export type MigrationDefinition = Migration & { readonly kind: "migration" };

export function migration(definition: Migration): MigrationDefinition {
  return { ...definition, kind: "migration" };
}
