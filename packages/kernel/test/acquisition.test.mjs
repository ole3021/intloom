import assert from "node:assert/strict";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { acquireKernel } from "@intloom/kernel/client";
import { npmFixture, npmLoom } from "./fixtures/npm.mjs";

test("acquisition never repairs a broken slot or writes to an unrelated global prefix", async (t) => {
  const { root, globalModulesDir, dataDir } = await npmFixture(t);
  const existing = "installed-loom";
  const dir = await npmLoom(globalModulesDir, { name: existing });
  const client = await acquireKernel({ dataDir, globalModulesDir });
  try {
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
    assert.deepEqual((await client.call("runs", {})).entries, []);
  } finally {
    await client.call("stop", { force: false });
  }
});
