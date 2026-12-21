import { z } from "zod";
import { absolutePathSchema } from "../loom/input.ts";

const path = { path: absolutePathSchema };
export const fileInputs = {
  read: z.strictObject(path),
  write: z.strictObject({
    ...path,
    content: z.string(),
    overwrite: z.boolean().optional(),
    deliver: z.boolean().optional(),
  }),
  // Older compiled Looms still send this operation to the host.
  save: z.strictObject({
    ...path,
    content: z.string(),
    description: z.string().optional(),
    overwrite: z.boolean().optional(),
  }),
  mkdir: z.strictObject(path),
  stat: z.strictObject({ ...path, followSymlinks: z.boolean().optional() }),
  list: z.strictObject(path),
  remove: z.strictObject({ ...path, recursive: z.boolean().optional() }),
  mkdtemp: z.strictObject({
    directory: absolutePathSchema,
    prefix: z
      .string()
      .regex(/^[a-zA-Z0-9_-]+$/)
      .optional(),
  }),
};

export interface FileInfo {
  readonly type: "file" | "directory" | "symlink" | "other";
  readonly size: number;
}
export interface DirectoryEntry {
  readonly name: string;
  readonly type: FileInfo["type"];
}

export type FileInput<Name extends keyof typeof fileInputs> = Readonly<
  z.input<(typeof fileInputs)[Name]>
>;

export interface FileTools {
  read(input: FileInput<"read">): Promise<string>;
  write(input: FileInput<"write">): Promise<void>;
  mkdir(input: FileInput<"mkdir">): Promise<void>;
  stat(input: FileInput<"stat">): Promise<FileInfo | null>;
  list(input: FileInput<"list">): Promise<readonly DirectoryEntry[]>;
  remove(input: FileInput<"remove">): Promise<void>;
  mkdtemp(input: FileInput<"mkdtemp">): Promise<string>;
}
