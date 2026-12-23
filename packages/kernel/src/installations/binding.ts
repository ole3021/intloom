import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { LocalBuildBinding } from "./contracts.ts";
import type { StartRunInput } from "../runs/contracts.ts";
import { readCompiledLoom } from "./compiled.ts";
import { LoomError } from "../errors.ts";
import type { openBuilds } from "./artifacts.ts";
import type { openNpmLooms } from "./npm.ts";

export function projectSelectionError() {
  return new LoomError(
    "load",
    "A project-only Loom requires a project selection",
    {
      details: { reason: "project-required" },
      info: "Enable the build with intloom project add and select it by package name and project directory.",
    },
  );
}

export async function resolveLocal(directory: string) {
  const root = await realpath(resolve(directory));
  const bound = await readCompiledLoom(root);
  const loom: LocalBuildBinding = {
    ...bound.manifest.package,
    loomProtocol: bound.manifest.loomProtocol,
    source: "local-build",
    directory: root,
  };
  return { loom, bound };
}

export async function bindSelected(
  selected: StartRunInput["loom"],
  npmLooms: Awaited<ReturnType<typeof openNpmLooms>>,
  dataDir: string,
  builds: ReturnType<typeof openBuilds>,
) {
  try {
    const { loom, bound } =
      selected.source === "local-build"
        ? await resolveLocal(selected.directory)
        : await npmLooms.bind(
            selected.name,
            "projectDir" in selected ? selected.projectDir : undefined,
            dataDir,
            selected.source === "managed" ? selected.version : undefined,
          );
    const pinned = await builds.pin(loom, bound);
    if (!isDeepStrictEqual(pinned.loom, selected))
      throw new LoomError("load", "The selected Loom has changed", {
        info: "Select it again and review its input and permissions.",
        details: { name: selected.name },
      });
    if (loom.source === "local-build" && bound.manifest.usage === "project")
      throw projectSelectionError();
    return pinned;
  } catch (cause) {
    if (cause instanceof LoomError) throw cause;
    throw new LoomError("load", "Could not bind the selected Loom", {
      cause,
      info: "Check the selected build or installation.",
    });
  }
}
