import {
  absolutePathSchema,
  compiledLoomSchema,
  loomIdSchema,
  packageIdentitySchema,
  type JsonValue,
  type LoomPermission,
  type LoomUsage,
  type PackageIdentity,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import type { LoomErrorData } from "../errors.ts";

const bindingFields = {
  directory: absolutePathSchema,
  schemaVersion: compiledLoomSchema.shape.schemaVersion,
};

export const localLoomBindingSchema = packageIdentitySchema.extend({
  ...bindingFields,
  source: z.literal("local-build"),
});

export type LocalLoomBinding = z.infer<typeof localLoomBindingSchema>;

export const npmLoomBindingSchema = z.discriminatedUnion("source", [
  packageIdentitySchema.extend({
    ...bindingFields,
    source: z.literal("npm-project"),
    projectDir: absolutePathSchema,
  }),
  packageIdentitySchema.extend({
    ...bindingFields,
    source: z.literal("npm-global"),
    globalModulesDir: absolutePathSchema,
    projectDir: absolutePathSchema.optional(),
  }),
]);
export type NpmLoomBinding = z.infer<typeof npmLoomBindingSchema>;

export type LoomBinding =
  | LocalLoomBinding
  | NpmLoomBinding
  // Historical Runs retain the source and directory recorded when they started.
  | (PackageIdentity & {
      readonly source: "installed";
      readonly directory: string;
      readonly schemaVersion: LocalLoomBinding["schemaVersion"];
    });

export const listLoomsSchema = z.strictObject({
  projectDir: z.string().min(1).optional(),
});
export const loadLoomSchema = listLoomsSchema.extend({ name: loomIdSchema });
export type ListLoomsOptions = z.input<typeof listLoomsSchema>;
export type LoadLoomInput = z.input<typeof loadLoomSchema>;

export type LoomListEntry = { readonly packageName: string } & (
  | {
      readonly status: "available";
      readonly name: string;
      readonly description?: string;
      readonly version: string;
      readonly source: NpmLoomBinding["source"];
      readonly usage: LoomUsage;
    }
  | { readonly status: "unavailable"; readonly error: LoomErrorData }
);

export interface LoomInputDescription {
  readonly kind: "default" | "custom";
  readonly schema?: Readonly<Record<string, JsonValue>>;
}

interface LoomPreview {
  readonly name: string;
  readonly description?: string;
  readonly requireWorkDir: boolean;
  readonly permissions: readonly LoomPermission[];
  readonly input: LoomInputDescription;
}

export interface LoadedLocalLoom extends LoomPreview {
  readonly loom: LocalLoomBinding;
}

export interface LoadedLoom extends LoomPreview {
  readonly loom: NpmLoomBinding;
  readonly usage: LoomUsage;
}
