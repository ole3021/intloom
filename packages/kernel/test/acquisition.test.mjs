import assert from "node:assert/strict";
import { chmod, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { acquireKernel } from "@intloom/kernel/client";
import { npmFixture, npmLoom, writeJson } from "./fixtures/npm.mjs";

test("acquisition imports a verified Loom without writing to the npm prefix or binding to future replacements", async (t) => {
  const { root, globalModulesDir, dataDir } = await npmFixture(t);
  const existing = "installed-loom";
  const dir = await npmLoom(globalModulesDir, { name: existing });
  const client = await acquireKernel({ dataDir, globalModulesDir });
  try {
    assert.equal(client.info.supportsLoomUpgrade, true);
    for (const input of [
      { name: "../relative" },
      { name: existing, projectDir: root },
      { name: existing, version: "1.2.3" },
    ])
      await assert.rejects(client.call("upgradeLoom", input), {
        type: "validation",
      });
    await assert.rejects(
      client.call("upgradeLoom", { name: "absent" }),
      /No installation/,
    );
    for (const input of [
      { name: existing },
      { name: existing, version: "1.2.3" },
    ]) {
      const selected = await client.call("acquireLoom", input);
      assert.equal(selected.entryKind, "code");
      assert.equal(
        selected.loom.directory,
        join(dataDir, "packages", existing, "1.2.3", "loom"),
      );
      assert.equal(selected.loom.source, "managed");
      assert.equal(selected.loom.importedFrom, globalModulesDir);
      assert.equal(selected.loom.version, "1.2.3");
    }
    for (const input of [
      { name: "@not/safe@1.0.0" },
      { name: "../relative" },
      { name: existing, version: "latest" },
      { name: existing, version: "^1" },
      { name: existing, projectDir: root },
    ])
      await assert.rejects(client.call("acquireLoom", input), {
        type: "validation",
      });
    const [installed] = await client.call("listInstallations", {});
    assert.equal(installed.default, true);
    assert.equal(
      await readFile(join(installed.directory, "main.js"), "utf8"),
      await readFile(join(dir, "main.js"), "utf8"),
    );
    await writeFile(join(dir, "main.js"), `throw Error("broken entry");`);
    const loaded = await client.call("acquireLoom", { name: existing });
    assert.equal(loaded.loom.directory, installed.directory);
    await chmod(join(installed.directory, "main.js"), 0o644);
    await writeFile(
      join(installed.directory, "main.js"),
      `throw Error("tampered");`,
    );
    await assert.rejects(client.call("acquireLoom", { name: existing }), (e) =>
      /artifact changed/.test(e.cause?.message),
    );
    await mkdir(join(globalModulesDir, "bad-package"));
    await assert.rejects(
      client.call("acquireLoom", { name: "bad-package" }),
      /Could not load npm Loom/,
    );
    const target = join(root, "missing");
    await symlink(target, join(globalModulesDir, "bad-link"));
    await symlink(target, join(globalModulesDir, "@bad-scope"));
    for (const name of ["bad-link", "@bad-scope/missing"])
      await assert.rejects(
        client.call("acquireLoom", { name }),
        /Cannot resolve npm installation link/,
      );
    await symlink(dir, join(globalModulesDir, "linked"));
    await assert.rejects(
      client.call("installLoom", { name: "linked", fromGlobal: true }),
      /does not match/,
    );
    assert.deepEqual((await client.call("runs", {})).entries, []);
  } finally {
    await client.call("stop", { force: false });
  }
});

test("legacy discovery recognizes the old declaration and ignores ordinary SDK consumers", async (t) => {
  const { root, dataDir, globalModulesDir } = await npmFixture(t);
  const name = "@fixture/legacy-loom";
  const directory = join(globalModulesDir, name);
  await mkdir(directory, { recursive: true });
  const client = await acquireKernel({ dataDir, globalModulesDir });
  try {
    for (const metadata of [
      { name, version: "0.0.0", loom: null },
      { name: "another-package", version: "0.0.0" },
      { name, version: "invalid" },
    ]) {
      await writeJson(join(directory, "package.json"), metadata);
      await assert.rejects(
        client.call("upgradeLoom", { name }),
        (error) =>
          error.type === "load" &&
          error.details.issues.some((issue) => issue.path.includes("loom")),
      );
    }
    const consumer = join(globalModulesDir, "sdk-consumer");
    await mkdir(consumer);
    await writeJson(join(consumer, "package.json"), {
      name: "sdk-consumer",
      version: "1.0.0",
      dependencies: { "@intloom/loom-sdk": "0.6.0" },
    });
    await writeJson(join(directory, "package.json"), {
      name,
      version: "9.10.0",
    });
    assert.deepEqual(await client.call("listLooms", {}), []);
    await writeFile(join(directory, "loom.yaml"), "name: Legacy\n");
    const items = await client.call("listLooms", {});
    assert.equal(items.length, 1);
    const [item] = items;
    assert.equal(item.packageName, name);
    assert.equal(item.status, "unavailable");
    assert.equal(item.error.details.reason, "incompatible-loom");
    await assert.rejects(
      client.call("acquireLoom", { name }),
      (e) =>
        e.details.reason === "incompatible-loom" &&
        e.details.version === "9.10.0",
    );
    await npmLoom(globalModulesDir, {
      usage: "project",
      name: "project-example",
    });
    await assert.rejects(
      client.call("upgradeLoom", { name: "project-example" }),
      /requires an Intloom project/,
    );
    const project = join(root, "project");
    await mkdir(join(project, "node_modules"), { recursive: true });
    await writeJson(join(project, "intloom.json"), {
      schemaVersion: "0.6",
      looms: { [name]: "*" },
    });
    await writeJson(join(project, "package.json"), {
      dependencies: { [name]: "*" },
    });
    await symlink(
      join(globalModulesDir, "@fixture"),
      join(project, "node_modules", "@fixture"),
    );
    await assert.rejects(
      client.call("resolveLoom", { name, projectDir: project }),
      (e) => e.type === "load" && e.details?.reason !== "incompatible-loom",
    );
    assert.deepEqual((await client.call("runs", {})).entries, []);
  } finally {
    await client.call("stop", { force: false });
  }
});
