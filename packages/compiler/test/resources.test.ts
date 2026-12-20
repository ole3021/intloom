import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { CompilerIssue } from "../src/contracts.ts";
import { collectResources } from "../src/resources/collect.ts";
import { build, check } from "../src/index.ts";
import { fixture } from "./fixtures/project.ts";

test("resource aliases cannot include private files or build output", async (t) => {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "intloom-resources-")),
  );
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
  assert.equal(publicIssues[0]?.code, "INVALID_RESOURCE");
  assert.deepEqual(await readdir(stage), []);
});

test("a declared child must exist before its parent can cover it; Skill names are exact", async (t) => {
  const root = await fixture(t, "agent");
  const yaml = join(root, "loom.yaml");
  await writeFile(
    yaml,
    'schemaVersion: "0.6"\nname: Agent\nentry: ./src/assistant.ts#researcher\nresources: [./assets, ./assets/detail.txt]\n',
  );
  const missing = await check(root);
  assert.ok(!missing.passed);
  assert.equal(missing.issues[0].file, "assets/detail.txt");
  assert.equal(missing.issues[0].code, "MISSING_RESOURCE");
  await writeFile(join(root, "assets/detail.txt"), "ok");
  const built = await build(root);
  assert.ok(built.built, JSON.stringify(built));
  assert.deepEqual(built.loomJson.resources, ["./assets", "./skills/research"]);
  await rename(
    join(root, "skills/research/SKILL.md"),
    join(root, "skills/research/skill.md"),
  );
  const bad = await check(root);
  assert.ok(!bad.passed);
  assert.equal(bad.issues[0].code, "INVALID_SKILL");
});
