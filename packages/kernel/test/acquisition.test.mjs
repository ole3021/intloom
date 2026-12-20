import assert from "node:assert/strict";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { acquireKernel } from "@intloom/kernel/client";
import { npmFixture, npmLoom, writeJson } from "./fixtures/npm.mjs";

test("acquisition never repairs a broken slot or writes to an unrelated global prefix", async (t) => {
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
      /No global installation/,
    );
    await assert.rejects(
      client.call("upgradeLoom", { name: existing }),
      /Cannot match npm's global prefix/,
    );
    for (const input of [
      { name: existing },
      { name: existing, version: "1.2.3" },
    ]) {
      const selected = await client.call("acquireLoom", input);
      assert.equal(selected.entryKind, "code");
      assert.equal(selected.loom.directory, dir);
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
    await assert.rejects(
      client.call("acquireLoom", { name: "absent" }),
      /Cannot match npm's global prefix/,
    );
    await writeFile(join(dir, "main.js"), `throw Error("broken entry");`);
    await assert.rejects(client.call("upgradeLoom", { name: existing }), (e) =>
      /artifact changed/.test(e.cause?.message),
    );
    await assert.rejects(
      client.call("acquireLoom", { name: existing, version: "2.0.0" }),
      (e) => /artifact changed/.test(e.cause?.message),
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
      client.call("upgradeLoom", { name: "linked" }),
      /linked npm package/,
    );
    assert.deepEqual((await client.call("runs", {})).entries, []);
  } finally {
    await client.call("stop", { force: false });
  }
});

test("only recognized legacy global packages can bypass the missing marker during upgrade", async (t) => {
  const { root, dataDir, globalModulesDir } = await npmFixture(t);
  const name = "@intloom/hello-loom";
  const directory = join(globalModulesDir, name);
  await mkdir(directory, { recursive: true });
  const client = await acquireKernel({ dataDir, globalModulesDir });
  try {
    for (const metadata of [
      { name, version: "0.6.0" },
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
    await writeJson(join(directory, "package.json"), {
      name,
      version: "0.0.0",
    });
    const [item] = await client.call("listLooms", {});
    assert.equal(item.status, "unavailable");
    assert.equal(item.error.details.reason, "incompatible-loom");
    await assert.rejects(
      client.call("upgradeLoom", { name }),
      /Cannot match npm's global prefix/,
    );
    await npmLoom(globalModulesDir, {
      usage: "project",
      name: "project-example",
    });
    await assert.rejects(
      client.call("upgradeLoom", { name: "project-example" }),
      /requires a Loom project/,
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
      join(globalModulesDir, "@intloom"),
      join(project, "node_modules", "@intloom"),
    );
    await assert.rejects(
      client.call("loadLoom", { name, projectDir: project }),
      (e) => e.type === "load" && e.details?.reason !== "incompatible-loom",
    );
    assert.deepEqual((await client.call("runs", {})).entries, []);
  } finally {
    await client.call("stop", { force: false });
  }
});
