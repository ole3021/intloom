import type { Common } from "./options.ts";
export function location(flags: Common) {
  return flags.dataDir ? { dataDir: flags.dataDir } : {};
}
export async function clientFor(
  flags: Common & { env?: readonly string[]; globalModulesDir?: string },
  signal: AbortSignal,
) {
  const { acquireKernel } = await import("@intloom/kernel/client");
  return acquireKernel(
    {
      ...location(flags),
      ...(flags.env && { omitStartupEnv: flags.env }),
      ...(flags.globalModulesDir && {
        globalModulesDir: flags.globalModulesDir,
      }),
    },
    signal,
  );
}
