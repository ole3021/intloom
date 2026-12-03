import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { CompilerIssue } from "../src/contracts.ts";
import { collectResources } from "../src/resources/collect.ts";

test("resource aliases cannot include private files or build output", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "intloom-resources-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const stage = join(root, "stage");
  await mkdir(stage);
  await mkdir(join(root, ".design-notes"));
  await mkdir(join(root, "dist"));
  await writeFile(join(root, ".env"), "fixture private configuration");
  await writeFile(
    join(root, ".design-notes/discussion.md"),
    "fixture private notes",
  );
  await writeFile(join(root, "dist/previous.txt"), "previous output");
  await symlink(join(root, ".env"), join(root, "settings.txt"));
  await symlink(join(root, ".design-notes"), join(root, "notes"), "junction");
  await symlink(join(root, "dist"), join(root, "previous"), "junction");

  const issues: CompilerIssue[] = [];
  await collectResources(
    root,
    stage,
    ["settings.txt", "notes", "previous"],
    [join(root, "dist")],
    issues,
  );
  assert.equal(issues.length, 3);
  assert.ok(issues.every((issue) => issue.code === "INVALID_RESOURCE"));
  assert.deepEqual(await readdir(stage), []);

  await mkdir(join(root, "public"));
  await writeFile(join(root, "public/guide.md"), "Public guide");
  await symlink(join(root, "public"), join(root, "guide"), "junction");
  const publicIssues: CompilerIssue[] = [];
  await collectResources(root, stage, ["guide"], [], publicIssues);
  assert.deepEqual(publicIssues, []);
  assert.equal(
    await readFile(join(stage, "guide/guide.md"), "utf8"),
    "Public guide",
  );
});
