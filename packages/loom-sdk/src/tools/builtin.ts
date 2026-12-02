import { fileInputs } from "./fs.ts";
import { processInputSchema } from "./process.ts";
import { askInputSchema } from "./user.ts";

export const builtinTools = {
  "fs.read": {
    description: "Read a UTF-8 file at a complete path.",
    input: fileInputs.read,
  },
  "fs.write": {
    description: "Write a UTF-8 file at a complete path.",
    input: fileInputs.write,
  },
  "fs.mkdir": {
    description: "Create a directory and its parents at a complete path.",
    input: fileInputs.mkdir,
  },
  "fs.stat": {
    description: "Inspect a path; missing paths return null.",
    input: fileInputs.stat,
  },
  "fs.list": {
    description: "List one directory level.",
    input: fileInputs.list,
  },
  "fs.remove": {
    description: "Remove a file or directory.",
    input: fileInputs.remove,
  },
  "fs.mkdtemp": {
    description: "Create a registered temporary directory.",
    input: fileInputs.mkdtemp,
  },
  "process.run": {
    description: "Run a command directly and return its execution receipt.",
    input: processInputSchema,
  },
  "user.ask": {
    description: "Ask the user a question and wait for their answer.",
    input: askInputSchema,
  },
} as const;

export type BuiltinTool = keyof typeof builtinTools;
