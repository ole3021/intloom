import { z } from "zod";
import { outputsSchema, relativePathSchema } from "./output.ts";
import { packageVersionSchema } from "./package.ts";

export const exportNameSchema = z.string().regex(/^[A-Za-z_$][\w$]*$/);
export const entryIdSchema = exportNameSchema.refine(
  (id) => id !== "default" && id !== "__proto__",
  "Use a named export identifier other than 'default' or '__proto__'",
);
export const singleEntryId = "main";
export const supportedLoomProtocols = ["0.8"] as const;
export const loomProtocolSchema = z.enum(supportedLoomProtocols, {
  error: ({ input }) =>
    `${input === undefined ? "Missing loomProtocol" : `Unsupported Loom protocol '${String(input)}'`}. Supported: ${supportedLoomProtocols.join(", ")}. Upgrade the Loom or Intloom.`,
});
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

const entryDeclaration = z.strictObject({
  name: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  entry: moduleReferenceSchema,
  mapInput: moduleReferenceSchema.optional(),
  output: outputsSchema.default({}),
});

export function checkDefaultEntry(
  {
    entries,
    defaultEntry,
  }: {
    entries?: object | undefined;
    defaultEntry?: string | undefined;
  },
  context: z.RefinementCtx,
) {
  if (
    defaultEntry !== undefined &&
    (!entries || !Object.hasOwn(entries, defaultEntry))
  )
    context.addIssue({
      code: "custom",
      path: ["defaultEntry"],
      message: "defaultEntry must name an ID in entries",
    });
}

export const loomDeclarationSchema = z
  .strictObject({
    loomProtocol: loomProtocolSchema,
    name: z.string().trim().min(1),
    description: z.string().optional(),
    entry: moduleReferenceSchema.optional(),
    entries: z
      .record(entryIdSchema, z.union([moduleReferenceSchema, entryDeclaration]))
      .refine(
        (entries) => Object.keys(entries).length > 0,
        "Declare at least one entry",
      )
      .optional(),
    defaultEntry: entryIdSchema.optional(),
    agent: moduleReferenceSchema.optional(),
    mapInput: moduleReferenceSchema.optional(),
    migrations: z
      .record(packageVersionSchema, moduleReferenceSchema)
      .optional(),
    usage: loomUsageSchema.default("standalone"),
    requireWorkDir: z.boolean().default(false),
    permissions: z.array(loomPermissionSchema).default([]),
    output: outputsSchema.default({}),
    resources: z.array(relativePathSchema).default([]),
  })
  .superRefine(checkDefaultEntry)
  .superRefine(({ entry, entries, output, mapInput }, context) => {
    if ((entry === undefined) === (entries === undefined))
      context.addIssue({
        code: "custom",
        path: ["entry"],
        message: "Declare exactly one of entry or entries",
      });
    if (!entries) return;
    if (mapInput || Object.keys(output).length)
      context.addIssue({
        code: "custom",
        path: [mapInput ? "mapInput" : "output"],
        message:
          "Declare input adapters and outputs on the corresponding entry",
      });
  });

export type LoomDeclaration = z.infer<typeof loomDeclarationSchema>;
export type LoomDeclarationSource = z.input<typeof loomDeclarationSchema>;
