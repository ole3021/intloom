import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { build, check } from "../src/index.ts";
import { fixture } from "./fixtures/project.ts";

test("cleanup issues preserve successful results and follow the primary error on failure", async (t) => {
  const root = await fs.realpath(await fixture(t));
  const { rm } = fs;
  try {
    fs.rm = async (path, options) => {
      if (
        dirname(String(path)) === root &&
        basename(String(path)).startsWith(".intloom-")
      )
        throw Object.assign(new Error("Locked"), { code: "EACCES" });
      return rm(path, options);
    };
    syncBuiltinESMExports();
    const checked = await check(root);
    assert.ok(checked.passed);
    assert.equal(checked.warnings?.[0].code, "CLEANUP_FAILED");
    await fs.mkdir(join(root, "dist"));
    const built = await build(root);
    assert.ok(built.built);
    assert.deepEqual(
      built.warnings?.map((w) => w.code),
      ["CLEANUP_FAILED", "CLEANUP_FAILED"],
    );
    assert.deepEqual(
      JSON.parse(await fs.readFile(join(root, "dist/loom.json"), "utf8")),
      built.loomJson,
    );
    await fs.appendFile(join(root, "src/main.ts"), '\nconst n:number="wrong";');
    const failed = await build(root);
    assert.ok(!failed.built);
    assert.deepEqual(
      failed.issues.map((i) => i.code),
      ["TS2322", "CLEANUP_FAILED"],
    );
  } finally {
    fs.rm = rm;
    syncBuiltinESMExports();
  }
});

test("a failed restore identifies a recoverable backup after the write error", async (t) => {
  const root = await fs.realpath(await fixture(t));
  const output = join(root, "dist");
  await fs.mkdir(output);
  await fs.writeFile(join(output, "old"), "keep");
  const { rename } = fs;
  try {
    fs.rename = async (from, to) => {
      if (to === output) throw new Error("Locked destination");
      await rename(from, to);
    };
    syncBuiltinESMExports();
    const result = await build(root);
    assert.ok(!result.built);
    assert.deepEqual(
      result.issues.map((i) => i.code),
      ["OUTPUT_WRITE_FAILED", "OUTPUT_RESTORE_FAILED"],
    );
    const recovery = result.issues[1];
    assert.ok(recovery?.file && recovery.suggestion?.includes(recovery.file));
    assert.match(recovery.file, /^\.intloom-previous-[^/]+\/dist$/);
    assert.equal(
      await fs.readFile(join(root, recovery.file, "old"), "utf8"),
      "keep",
    );
  } finally {
    fs.rename = rename;
    syncBuiltinESMExports();
  }
});
