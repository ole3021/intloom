import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  symlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { loomIdSchema } from "@intloom/loom-sdk/framework";
import { z } from "zod";
import type { BoundLoom } from "./compiled.ts";
import { isWithin } from "../paths.ts";
const sha = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");
const dependencies = z.object({
  dependencies: z.record(loomIdSchema, z.string()).optional(),
  peerDependencies: z.record(loomIdSchema, z.string()).optional(),
  peerDependenciesMeta: z
    .record(loomIdSchema, z.object({ optional: z.boolean().optional() }))
    .optional(),
  optionalDependencies: z.record(loomIdSchema, z.string()).optional(),
});
export type Stamp = Map<string, string>;
export function stamp(path: string) {
  const s = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  return s ? `${s.dev}/${s.ino}/${s.size}/${s.ctimeNs}/${s.mtimeNs}` : "";
}
export function unchanged(stamps: Stamp) {
  for (const [path, expected] of stamps)
    if (stamp(path) !== expected) return false;
  return true;
}

type PackageTree = {
  files: [string, string, number][];
  links: [string, number][];
};
export function capture(
  root: string,
  bound: BoundLoom,
  stamps: Stamp,
  stage?: string,
  signal?: AbortSignal,
) {
  return packageTree(root, stamps, stage, signal, bound);
}

export function captureRuntime(
  root: string,
  stage?: string,
  signal?: AbortSignal,
) {
  return packageTree(root, new Map(), stage, signal);
}

// Resolve the installed graph by real directory, including hoisting, cycles and distinct versions.
async function packageTree(
  root: string,
  stamps: Stamp,
  stage?: string,
  signal?: AbortSignal,
  bound?: BoundLoom,
) {
  const slot = (index: number) =>
    index === 0 ? (bound ? "loom" : "kernel") : `deps/${index}`;
  const paths = [root];
  const graph: PackageTree[] = [];
  for (const [i, source] of paths.entries()) {
    signal?.throwIfAborted();
    const destination = stage && join(stage, slot(i));
    const tree: PackageTree = { files: [], links: [] };
    graph.push(tree);
    const pkg = join(source, "package.json");
    stamps.set(pkg, stamp(pkg));
    const meta = dependencies.parse(JSON.parse(await readFile(pkg, "utf8")));
    const names = Object.keys({
      ...meta.dependencies,
      ...meta.peerDependencies,
      ...meta.optionalDependencies,
    }).sort();
    for (const name of names) {
      // Include empty nearer slots so adding a shadow dependency invalidates a cached resolution.
      let path: string | undefined;
      for (let parent = source; ; parent = dirname(parent)) {
        const slot = join(parent, "node_modules", name);
        const key = stamp(slot);
        stamps.set(slot, key);
        if (key) {
          path = await realpath(slot);
          break;
        }
        if (parent === dirname(parent)) break;
      }
      if (!path) {
        if (
          meta.optionalDependencies?.[name] ||
          meta.peerDependenciesMeta?.[name]?.optional
        )
          continue;
        throw new Error(`Cannot pin missing dependency ${name}`);
      }

      if (!paths.includes(path)) paths.push(path);
      const target = paths.indexOf(path);
      tree.links.push([name, target]);
      if (destination && stage) {
        const link = join(destination, "node_modules", name);
        await mkdir(dirname(link), { recursive: true });
        await symlink(
          relative(dirname(link), join(stage, slot(target))),
          link,
          "dir",
        );
      }
    }
    async function copy(file: string, expected?: string) {
      const path = join(source, file);
      signal?.throwIfAborted();
      if (i === 0 && !isWithin(source, await realpath(path)))
        throw new Error("Loom inventory file leaves its package");
      const stat = await lstat(path);
      if (!stat.isFile())
        throw new Error(`Cannot pin non-regular file ${file}`);
      stamps.set(path, stamp(path));
      const content = await readFile(path);
      const digest = sha(content);
      if (expected !== undefined && expected !== digest)
        throw new Error(`Loom artifact changed: ${file}`);
      const mode = stat.mode & 0o111 ? 0o555 : 0o444;
      tree.files.push([file, digest, mode]);
      if (destination) {
        const target = join(destination, file);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, content, { flag: "wx", mode });
      }
    }
    async function walk(dir: string) {
      const base = join(source, dir);
      if (bound) stamps.set(base, stamp(base));
      const entries = bound
        ? await readdir(base, { withFileTypes: true })
        : readdirSync(base, { withFileTypes: true });
      if (!bound && destination)
        mkdirSync(join(destination, dir), { recursive: true });
      for (const entry of entries) {
        if (
          ["node_modules", ".git", ".turbo", ".npmrc", ".env"].includes(
            entry.name,
          ) ||
          entry.name.startsWith(".env.")
        )
          continue;
        const path = join(dir, entry.name);
        if (entry.isDirectory()) await walk(path);
        else if (entry.isFile()) {
          if (bound) await copy(path);
          else copyRuntimeFile(path);
        } else
          throw new Error(`Unsupported dependency link or device: ${path}`);
      }
    }
    function copyRuntimeFile(file: string) {
      const path = join(source, file);
      const mode = lstatSync(path).mode & 0o111 ? 0o555 : 0o444;
      const content = readFileSync(path);
      tree.files.push([file, sha(content), mode]);
      if (destination)
        writeFileSync(join(destination, file), content, { flag: "wx", mode });
    }
    if (i === 0 && bound) {
      const { artifact } = bound.manifest;
      const file = join(source, "loom.json");
      stamps.set(file, stamp(file));
      for (const item of artifact.files) await copy(item.path, item.sha256);
      if (destination)
        await writeFile(
          join(destination, "loom.json"),
          JSON.stringify(bound.manifest),
          { mode: 0o444 },
        );
    } else if (i === 0) {
      await walk("dist");
      copyRuntimeFile("package.json");
    } else await walk("");
    tree.files.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  }
  return sha(
    JSON.stringify({ buildId: bound?.manifest.artifact.buildId, graph }),
  );
}
