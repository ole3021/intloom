import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("the development launcher runs outside the checkout and preserves another command", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "intloom-dev-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const binDir = join(cwd, "dev bin");
  const launcher = join(binDir, "intloom-dev");
  const args = [
    fileURLToPath(new URL("../scripts/install-dev-cli.ts", import.meta.url)),
    "--bin-dir",
    binDir,
  ];
  const options = {
    cwd,
    encoding: "utf8",
    env: { ...process.env, INTLOOM_CLI_LANG: "en" },
  } as const;
  execFileSync(process.execPath, args, options);
  execFileSync(process.execPath, args, options);
  const help = execFileSync(launcher, ["--help"], options);
  assert.match(help, /intloom-dev .*project.*Run ID/);
  assert.ok(!help.includes("\x1b"));
  const { version } = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  assert.equal(execFileSync(launcher, ["--version"], options).trim(), version);
  const removed = spawnSync(launcher, ["unknown", "example"], options);
  assert.equal(removed.status, 2);
  assert.match(removed.stderr, /intloom-dev run --help/);

  const other = readFileSync(launcher, "utf8").replace(
    /^# Entry: .*$/m,
    '# Entry: "/another/checkout/apps/cli/dist/bin.js"',
  );
  writeFileSync(launcher, other);
  const conflict = spawnSync(process.execPath, args, options);
  assert.equal(conflict.status, 1);
  assert.match(conflict.stderr, /Refusing to replace/);
  assert.equal(readFileSync(launcher, "utf8"), other);
});

test("development and release commands own separate Kernels unless --data-dir is explicit", (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "intloom-profiles-")));
  const entry = fileURLToPath(new URL("../dist/bin.js", import.meta.url));
  function kernel(name: string, operation: string, ...options: string[]) {
    return JSON.parse(
      execFileSync(
        process.execPath,
        [entry, "kernel", operation, "--json", ...options],
        {
          env: { ...process.env, INTLOOM_CLI_NAME: name, HOME: home },
          encoding: "utf8",
        },
      ),
    ).result;
  }
  t.after(() => {
    for (const name of ["intloom-dev", "intloom"]) kernel(name, "stop");
    rmSync(home, { recursive: true, force: true });
  });
  const release = kernel("intloom", "start");
  assert.equal(release.dataDir, join(home, ".intloom"));
  assert.equal(kernel("intloom-dev", "status").status, "stopped");
  const dev = kernel("intloom-dev", "start");
  assert.equal(dev.dataDir, join(home, ".intloom-dev"));
  assert.notEqual(dev.instanceId, release.instanceId);
  assert.equal(
    kernel("intloom-dev", "status", "--data-dir", release.dataDir).instanceId,
    release.instanceId,
  );
  kernel("intloom-dev", "stop");
  assert.equal(kernel("intloom", "status").instanceId, release.instanceId);
});
