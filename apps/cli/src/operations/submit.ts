import type { StartRunInput } from "@intloom/kernel";
import type { KernelOperations } from "@intloom/kernel/protocol";
import type { KernelClient } from "@intloom/kernel/client";
import { InputError } from "../input.ts";

export function environment(
  names: readonly string[] = [],
  source: Readonly<Record<string, string | undefined>> = process.env,
) {
  const values: Record<string, string> = Object.create(null);
  for (const name of names) {
    if (!name || name.includes("=")) throw new InputError("envName");
    const value = source[name];
    if (value === undefined) throw new InputError("missingEnv", name);
    values[name] = value;
  }
  return names.length ? { env: values } : {};
}

export function submitRun(
  client: KernelClient,
  request: StartRunInput,
  signal?: AbortSignal,
) {
  return client.call("startRun", request, signal);
}

export function resumeRun(
  client: KernelClient,
  request: KernelOperations["resume"]["input"],
  signal?: AbortSignal,
) {
  return client.call("resume", request, signal);
}
