import { lstat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { packageIdentitySchema } from "@intloom/loom-sdk/framework";
import { InputError } from "./input.ts";

const packageRequest = packageIdentitySchema.partial({ version: true });

export async function loomTarget(target: string, cwd: string) {
  const directory = resolve(cwd, target);
  if (
    isAbsolute(target) ||
    target.startsWith(".") ||
    (target.includes("/") && !target.startsWith("@"))
  )
    return { directory };
  const existing = await lstat(directory).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    },
  );
  if (existing) return { directory };
  const separator = target.lastIndexOf("@");
  const parsed = packageRequest.safeParse(
    separator > 0
      ? {
          name: target.slice(0, separator),
          version: target.slice(separator + 1),
        }
      : { name: target },
  );
  if (parsed.success) return parsed.data;
  if (!target.includes("@") && !target.includes(":")) return { directory };
  throw new InputError(
    "Expected an npm package name or name@exact-version. Use ./ for a local path.",
  );
}
