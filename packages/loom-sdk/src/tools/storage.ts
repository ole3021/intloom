import type { JsonValue, JsonData } from "../json.ts";
import type { KeyValueStorage } from "./store.ts";

export interface StorageOptions {
  readonly scope?: "run" | "loom";
}

export type StorageSet = <Data>(
  key: string,
  value: JsonValue | (Data & Extract<JsonData<Data>, JsonValue>),
  options?: StorageOptions,
) => Promise<void>;

export interface StorageTools {
  get(key: string, options?: StorageOptions): Promise<JsonValue | undefined>;
  set: StorageSet;
  delete(key: string, options?: StorageOptions): Promise<void>;
  list(
    options?: StorageOptions &
      NonNullable<Parameters<KeyValueStorage["list"]>[0]>,
  ): ReturnType<KeyValueStorage["list"]>;
}
