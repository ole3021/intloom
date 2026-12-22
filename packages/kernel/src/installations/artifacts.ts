import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { LoomError } from "../errors.ts";
import { buildsDirectory } from "../paths.ts";
import { readCompiledLoom, type BoundLoom } from "./compiled.ts";
import { capture, stamp, unchanged, type Stamp } from "./snapshot.ts";
import type {
  LoomBinding,
  LocalBuildBinding,
  NamedLoomBinding,
} from "./contracts.ts";
export function openBuilds(dataDir: string, signal: AbortSignal) {
  const base = buildsDirectory(dataDir);
  async function restore(loom: LoomBinding) {
    try {
      if (!("installationId" in loom) || !loom.installationId)
        throw new Error("Run has no installed artifact");
      const directory = join(
        base,
        z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .parse(loom.installationId),
        "loom",
      );
      const bound = await readCompiledLoom(directory);
      if (
        bound.manifest.loomProtocol !== loom.loomProtocol ||
        bound.manifest.package.name !== loom.name ||
        bound.manifest.package.version !== loom.version ||
        bound.manifest.artifact.buildId !== loom.buildId ||
        (await capture(directory, bound, new Map(), undefined, signal)) !==
          loom.installationId
      )
        throw new Error("Mismatched installed build");
      return bound;
    } catch (cause) {
      throw new LoomError(
        "load",
        "The original Workflow build is unavailable or has changed",
        { cause, info: "Restore the verified build or start a new Run." },
      );
    }
  }
  async function materialize(directory: string, bound: BoundLoom) {
    await mkdir(base, { recursive: true });
    const stage = await mkdtemp(join(base, ".prepare-"));
    const stamps: Stamp = new Map();
    try {
      const installationId = await capture(
        directory,
        bound,
        stamps,
        stage,
        signal,
      );
      const target = join(base, installationId);
      const check = () => {
        signal.throwIfAborted();
        if (!unchanged(stamps))
          throw new LoomError(
            "load",
            "The selected Loom installation has changed",
          );
      };
      check();
      await readCompiledLoom(join(stage, "loom"));
      let exists = false;
      try {
        await rename(stage, target);
      } catch (error) {
        if (
          !["EEXIST", "ENOTEMPTY"].includes(
            (error as NodeJS.ErrnoException).code ?? "",
          )
        )
          throw error;
        exists = true;
      }
      const root = join(target, "loom");
      const pinned = await readCompiledLoom(root);
      if (
        pinned.manifest.artifact.buildId !== bound.manifest.artifact.buildId ||
        (exists &&
          (await capture(root, pinned, new Map(), undefined, signal)) !==
            installationId)
      )
        throw new Error("Changed Kernel build cache");
      const pinnedStamps: Stamp = new Map();
      for (const { path } of pinned.manifest.artifact.files) {
        const file = join(root, path);
        pinnedStamps.set(file, stamp(file));
      }
      const verifyCurrent = () => {
        check();
        if (!unchanged(pinnedStamps))
          throw new LoomError("load", "The pinned Loom build has changed");
      };
      return { installationId, bound: pinned, stamps, check: verifyCurrent };
    } finally {
      await rm(stage, { recursive: true, force: true });
    }
  }
  const builds = new Map<string, ReturnType<typeof materialize>>();
  async function pin<T extends LocalBuildBinding | NamedLoomBinding>(
    loom: T,
    bound: BoundLoom,
  ) {
    const buildId = bound.manifest.artifact.buildId;
    const key = loom.directory;
    let pending = builds.get(key);
    if (pending) {
      const known = await pending;
      if (
        known.bound.manifest.artifact.buildId !== buildId ||
        !unchanged(known.stamps)
      )
        pending = undefined;
    }
    if (!pending) {
      pending = materialize(key, bound);
      builds.set(key, pending);
      void pending.catch(() => {
        if (builds.get(key) === pending) builds.delete(key);
      });
    }
    const installed = await pending;
    if (loom.installationId && loom.installationId !== installed.installationId)
      throw new LoomError(
        "load",
        "The managed Loom or its dependencies have changed",
      );
    return {
      loom: { ...loom, buildId, installationId: installed.installationId },
      bound: installed.bound,
      check: installed.check,
    };
  }
  return {
    pin,
    restore,
    close() {
      builds.clear();
    },
  };
}
