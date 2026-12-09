import type { StartRunInput } from "@intloom/kernel";
import type { AcquireLoomInput } from "@intloom/kernel/protocol";
import { acquireKernel } from "@intloom/kernel/client";
import { InputError, readJsonInput } from "./input.ts";
import { withCommandIO, type RunHost } from "./io.ts";

export type { RunHost } from "./io.ts";
export interface RunOptions {
  readonly directory?: string;
  readonly packageName?: string;
  readonly acquire?: AcquireLoomInput;
  readonly projectDir?: string;
  readonly globalModulesDir?: string;
  readonly input?: string;
  readonly inputFile?: string;
  readonly dataDir?: string;
  readonly workDir?: string;
  readonly env?: readonly string[];
  readonly json: boolean;
}

export function runLoom(options: RunOptions, host: RunHost): Promise<number> {
  return withCommandIO("run", options.json, host, async (signal) => {
    const env: Record<string, string> = Object.create(null);
    for (const name of options.env ?? []) {
      if (!name || name.includes("="))
        throw new InputError(
          "--env expects an environment variable name, without a value.",
        );
      const value = process.env[name];
      if (value === undefined)
        throw new InputError(`Environment variable '${name}' is not set.`);
      env[name] = value;
    }
    const input = await readJsonInput(
      options.input,
      options.inputFile,
      host.stdin ?? process.stdin,
      signal,
    );
    const client = await acquireKernel({
      ...(options.env && { omitStartupEnv: options.env }),
      ...(options.dataDir && { dataDir: options.dataDir }),
      ...(options.globalModulesDir && {
        globalModulesDir: options.globalModulesDir,
      }),
    });
    const selected = options.acquire
      ? await client.call("acquireLoom", options.acquire, signal)
      : await client.call(
          "loadLoom",
          options.packageName !== undefined
            ? {
                name: options.packageName,
                ...(options.projectDir && { projectDir: options.projectDir }),
              }
            : { directory: options.directory ?? "" },
          signal,
        );
    const request: StartRunInput = {
      loom: selected.loom,
      input,
      ...(options.workDir !== undefined && { workDir: options.workDir }),
      ...(options.env?.length && { env }),
    };
    const { runId } = await client.call("startRun", request, signal);
    host.stdout(
      options.json ? JSON.stringify({ command: "run", runId }) : runId,
    );
    return 0;
  });
}
