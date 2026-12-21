import { z } from "zod";
import { outputsSchema, relativePathSchema } from "./output.ts";
import { packageVersionSchema } from "./package.ts";

export const exportNameSchema = z.string().regex(/^[A-Za-z_$][\w$]*$/);
export const loomPermissionSchema = z.enum(["input.read", "storage.create"]);
export type LoomPermission = z.infer<typeof loomPermissionSchema>;
export const loomUsageSchema = z.enum(["standalone", "project"]);
export type LoomUsage = z.infer<typeof loomUsageSchema>;

export const moduleReferenceSchema = z.string().refine((reference) => {
  const [path, name, extra] = reference.split("#");
  return (
    path?.startsWith("./") &&
    relativePathSchema.safeParse(path).success &&
    /\.m?ts$/.test(path) &&
    !/\.d\.m?ts$/.test(path) &&
    extra === undefined &&
    (name === undefined || exportNameSchema.safeParse(name).success)
  );
}, "Use a TypeScript source path starting with './' and ending in .ts or .mts, optionally followed by #exportName. For example: ./main.ts");

export const loomManifestSchema = z
  .strictObject({
    schemaVersion: z.enum(["0.6", "0.7"]),
    name: z.string().trim().min(1),
    description: z.string().optional(),
    entry: moduleReferenceSchema,
    agent: moduleReferenceSchema.optional(),
    fromEntryInput: moduleReferenceSchema.optional(),
    migrations: z
      .record(packageVersionSchema, moduleReferenceSchema)
      .optional(),
    usage: loomUsageSchema.default("standalone"),
    requireWorkDir: z.boolean().default(false),
    permissions: z.array(loomPermissionSchema).default([]),
    output: outputsSchema.default({}),
    resources: z.array(relativePathSchema).default([]),
  })
  .refine(
    ({ schemaVersion, migrations }) => !migrations || schemaVersion === "0.7",
    {
      path: ["migrations"],
      message: "Shared Store migrations require schemaVersion 0.7",
    },
  );

export type LoomManifest = z.infer<typeof loomManifestSchema>;
export type LoomManifestSource = z.input<typeof loomManifestSchema>;
