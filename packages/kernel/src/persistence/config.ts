import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import type { z } from "zod";
import { decodeUtf8 } from "@intloom/loom-sdk/framework";
import { LoomError } from "../errors.ts";

// Each local settings edit is one synchronous read/modify/rename in the owning service.
export function readConfig<T>(
  file: string,
  schema: z.ZodType<T>,
): T | undefined {
  let value: unknown;
  try {
    value = JSON.parse(decodeUtf8(readFileSync(file)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw new LoomError(
      "validation",
      `Cannot read JSON configuration: ${file}`,
      { details: { file }, info: "Check file permissions and JSON syntax." },
    );
  }
  const result = schema.safeParse(value);
  if (!result.success) {
    const key = result.error.issues[0]?.path.join(".") || "root";
    throw new LoomError(
      "validation",
      `Invalid configuration at ${key} in ${file}`,
      { details: { file, key } },
    );
  }
  return result.data;
}

export function writeConfig(file: string, value: unknown) {
  const temp = `${file}.${randomUUID()}.tmp`;
  mkdirSync(dirname(file), { recursive: true });
  try {
    writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, {
      mode: 0o600,
      flag: "wx",
    });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}
