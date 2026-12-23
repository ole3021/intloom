import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { DestinationExists, initLoom } from "../../src/init.ts";

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "intloom-init-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test("initializing an existing repository preserves its metadata, dependencies and documentation byte for byte", async (t) => {
  const dir = await fixture(t);
  const original = {
    "README.md": "existing documentation",
    LICENSE: "copyright",
    "note.md": "notes",
    "package.json": JSON.stringify({
      name: "@example/notes",
      version: "1.0.0",
      type: "module",
      scripts: { test: "node --test" },
      dependencies: { "@intloom/loom-sdk": "~0.8.1", extra: "1" },
    }),
    "package-lock.json": "locked",
  };
  await mkdir(join(dir, ".git"));
  for (const [name, data] of Object.entries(original))
    await writeFile(join(dir, name), data);
  const result = await initLoom(dir, undefined, "0.8.2", "project");
  assert.deepEqual(result, { name: "@example/notes", sdk: "~0.8.1" });
  assert.match(
    await readFile(join(dir, "loom.yaml"), "utf8"),
    /usage: project\nentry: \.\/main.ts/,
  );
  for (const [name, data] of Object.entries(original))
    assert.equal(await readFile(join(dir, name), "utf8"), data);
  assert.deepEqual(
    (await readdir(dir)).sort(),
    [".git", ...Object.keys(original), "loom.yaml", "main.ts"].sort(),
  );
});

test("all starter conflicts fail before creating a file or changing a declaration", async (t) => {
  const dir = await fixture(t);
  const valid = {
    name: "example",
    version: "1.0.0",
    type: "module",
    dependencies: { "@intloom/loom-sdk": "0.8.0" },
  };
  const pkg = join(dir, "package.json");
  for (const contents of [
    "{",
    `{"name":"example",${JSON.stringify(valid).slice(1)}`,
    ...[
      { type: "commonjs" },
      { name: "path" },
      { name: "other" },
      { version: "" },
      { dependencies: {} },
      { dependencies: { "@intloom/loom-sdk": "0.6.1" } },
      { dependencies: { "@intloom/loom-sdk": "latest" } },
      { peerDependencies: {} },
      { dependencies: { ...valid.dependencies, other: "file:../other" } },
    ].map((fields) => JSON.stringify({ ...valid, ...fields })),
  ]) {
    await writeFile(pkg, contents);
    await assert.rejects(initLoom(dir, "example", "0.8.0"), DestinationExists);
    assert.deepEqual(await readdir(dir), ["package.json"]);
    assert.equal(await readFile(pkg, "utf8"), contents);
  }
  await rm(pkg);
  await symlink("missing", join(dir, "main.ts"));
  await writeFile(join(dir, "loom.yaml"), "original");
  await assert.rejects(
    initLoom(dir, "example", "0.8.0"),
    /loom\.yaml.*main\.ts/,
  );
  assert.deepEqual((await readdir(dir)).sort(), ["loom.yaml", "main.ts"]);
});
