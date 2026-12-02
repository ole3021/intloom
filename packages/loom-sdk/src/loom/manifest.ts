import { z } from "zod";
import { outputsSchema, relativePathSchema } from "./output.ts";

export const exportNameSchema = z.string().regex(/^[A-Za-z_$][\w$]*$/);
export const loomPermissionSchema = z.enum(["input.read", "storage.create"]);
export type LoomPermission = z.infer<typeof loomPermissionSchema>;
export const loomUsageSchema = z.enum(["standalone", "project"]);
export type LoomUsage = z.infer<typeof loomUsageSchema>;

export const moduleReferenceSchema = z.string().refine((reference) => {
  const [path, name, extra] = reference.split("#");
  return (
    path !== undefined &&
    relativePathSchema.safeParse(path).success &&
    /\.(?:ts|mts|js|mjs)$/.test(path) &&
    extra === undefined &&
    (name === undefined || exportNameSchema.safeParse(name).success)
  );
}, "Expected a local .ts, .mts, .js or .mjs module, optionally followed by #exportName");

export const loomManifestSchema = z.strictObject({
  schemaVersion: z.literal("0.6"),
  name: z.string().trim().min(1),
  description: z.string().optional(),
  entry: moduleReferenceSchema,
  agent: moduleReferenceSchema.optional(),
  fromEntryInput: moduleReferenceSchema.optional(),
  usage: loomUsageSchema.default("standalone"),
  requireWorkDir: z.boolean().default(false),
  permissions: z.array(loomPermissionSchema).default([]),
  output: outputsSchema.default({}),
  resources: z.array(relativePathSchema).default([]),
});

export type LoomManifest = z.infer<typeof loomManifestSchema>;
export type LoomManifestSource = z.input<typeof loomManifestSchema>;
