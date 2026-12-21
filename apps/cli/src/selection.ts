import { lstat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { InputError } from "./input.ts";

export function isPathTarget(target: string) {
  return (
    isAbsolute(target) ||
    target.startsWith(".") ||
    (target.includes("/") && !target.startsWith("@"))
  );
}
export async function loomTarget(target: string, cwd: string) {
  const directory = resolve(cwd, target);
  if (isPathTarget(target)) return { directory };
  const existing = await lstat(directory).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    },
  );
  if (existing) return { directory };
  return (await parsePackage(target)) ?? { directory };
}

async function parsePackage(target: string) {
  const { packageIdentitySchema } = await import("@intloom/loom-sdk/framework");
  const packageRequest = packageIdentitySchema.partial({ version: true });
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
  if (!target.includes("@") && !target.includes(":")) return;
  throw new InputError("invalidTarget");
}

export async function packageTarget(target: string) {
  const parsed = await parsePackage(target);
  if (!parsed) throw new InputError("invalidTarget");
  return parsed;
}
