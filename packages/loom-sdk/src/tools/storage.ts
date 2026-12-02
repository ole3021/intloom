import { z } from "zod";
import type { JsonValue } from "../json.ts";
import type { KeyValueStorage } from "./store.ts";

export const storageSaveSchema = z.strictObject({
  filename: z
    .string()
    .min(1)
    .refine(
      (name) => name !== "." && name !== ".." && !/[\\/\0<>:"|?*]/.test(name),
      "Expected a single filename without directory separators",
    ),
  content: z.string(),
  description: z.string().optional(),
});

interface StorageOptions {
  readonly scope?: "run" | "loom";
}

export interface StorageTools {
  get(key: string, options?: StorageOptions): Promise<JsonValue | undefined>;
  set(key: string, value: JsonValue, options?: StorageOptions): Promise<void>;
  delete(key: string, options?: StorageOptions): Promise<void>;
  list(
    options?: StorageOptions &
      NonNullable<Parameters<KeyValueStorage["list"]>[0]>,
  ): ReturnType<KeyValueStorage["list"]>;
}
