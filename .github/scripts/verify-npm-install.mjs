import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

export function verificationTimeout(deadline) {
  if (deadline === undefined) return 180_000;
  const remaining = deadline - Date.now();
  assert.ok(remaining > 0, "npm installation verification deadline expired");
  return Math.min(180_000, remaining);
}

export function pendingInstall(error) {
  if (!error.cmd?.startsWith("npm install ")) return;
  if (error.killed && error.signal === "SIGTERM")
    return "npm install timed out";
  const code = error.stderr?.match(/^npm (?:error|ERR!) code (\w+)/m)?.[1];
  if (
    /^(?:E404|ETARGET|E408|E429|E5\d\d|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN)$/.test(
      code,
    )
  )
    return `npm install ${code}`;
}

export async function verifyInstall(
  pkg,
  registry,
  { upgradeFrom, cache, deadline } = {},
) {
  const { name, version, integrity, group } = pkg;
  const cwd = mkdtempSync(join(tmpdir(), "intloom-install-"));
  const options = {
    cwd,
    env: {
      PATH: process.env.PATH,
      HOME: cwd,
      npm_config_registry: registry,
      npm_config_update_notifier: "false",
      ...(cache && {
        npm_config_cache: cache,
        npm_config_prefer_offline: "true",
      }),
    },
  };
  const read = (path) => JSON.parse(readFileSync(join(cwd, path), "utf8"));
  try {
    writeFileSync(
      join(cwd, "package.json"),
      JSON.stringify({ private: true, type: "module" }),
    );
    const flags = [
      "install",
      "--ignore-scripts",
      "--engine-strict",
      "--no-audit",
      "--no-fund",
      "--replace-registry-host=never",
    ];
    const install = (directory, ...packages) =>
      exec("npm", [...flags, ...packages], {
        ...options,
        cwd: directory,
        timeout: verificationTimeout(deadline),
      });
    if (upgradeFrom) {
      await install(cwd, `${name}@${upgradeFrom}`);
      assert.equal(
        read(`node_modules/${name}/package.json`).version,
        upgradeFrom,
      );
    }
    await install(cwd, `${name}@${version}`);
    const installed =
      read("package-lock.json").packages[`node_modules/${name}`];
    assert.equal(installed.version, version);
    assert.equal(installed.integrity, integrity);
    assert.equal(read(`node_modules/${name}/package.json`).version, version);
    if (group === "cli") {
      const binary = join(cwd, "node_modules/.bin/intloom");
      const command =
        (bin) =>
        async (...args) =>
          (
            await exec(bin, args, {
              ...options,
              timeout: verificationTimeout(deadline),
            })
          ).stdout.trim();
      const cli = command(binary);
      const shortcut =
        name === "intloom" ? command(join(cwd, "node_modules/.bin/int")) : cli;
      assert.equal(
        await cli("--version"),
        name === "intloom" ? pkg.dependencies["@intloom/cli"] : version,
      );
      const help = await cli("--help");
      assert.match(help, /loom init.*loom inspect.*loom build/);
      if (name === "intloom") {
        const { bin } = read("node_modules/intloom/package.json");
        assert.equal(bin.int, bin.intloom);
        assert.equal(
          await shortcut("--version"),
          pkg.dependencies["@intloom/cli"],
        );
        assert.equal(await shortcut("--help"), help);
      }
      await shortcut("loom", "init", "greeting");
      const sdk = "@intloom/loom-sdk";
      const greeting = join(cwd, "greeting");
      const range = read("greeting/package.json").dependencies[sdk];
      const cliPackage = read("node_modules/@intloom/cli/package.json");
      assert.equal(range, `^${cliPackage.dependencies[sdk]}`);
      await install(greeting);
      await exec("npm", ["ls", "--depth=0", `${sdk}@${range}`], {
        ...options,
        cwd: greeting,
        timeout: verificationTimeout(deadline),
      });
      writeFileSync(
        join(cwd, "greeting/main.ts"),
        `import {code} from "@intloom/loom-sdk";export default code({fn({prompt}){return "Hello, "+(prompt || "world")+"!";}});`,
      );
      assert.equal(
        JSON.parse(await cli("loom", "inspect", "greeting", "--json")).result
          .passed,
        true,
      );
      await cli("loom", "build", "greeting");
      const data = ["--data-dir", join(cwd, "data")];
      try {
        await cli("project", "init", "--json", ...data);
        assert.deepEqual(read("intloom.json"), {
          schemaVersion: "0.6",
          looms: {},
        });
        const receipt = JSON.parse(
          await shortcut(
            "run",
            "greeting/dist",
            "--prompt",
            "Ada",
            "--json",
            ...data,
          ),
        );
        assert.equal(await cli(receipt.runId, ...data), "Hello, Ada!");
      } finally {
        // Always stop a started host, even after the verification deadline.
        await exec(binary, ["kernel", "stop", "--force", ...data], {
          ...options,
          timeout: 15_000,
        });
      }
    } else {
      await exec(
        process.execPath,
        ["--input-type=module", "-e", `await import(${JSON.stringify(name)})`],
        { ...options, timeout: verificationTimeout(deadline) },
      );
      if (group === "looms") {
        const manifest = read(`node_modules/${name}/loom.json`);
        assert.deepEqual(manifest.package, { name, version });
        assert.equal(manifest.artifact.buildId, pkg.buildId);
      }
    }
    console.log(
      `Verified ${upgradeFrom ? `upgrade from ${upgradeFrom}` : "installation"}: ${name}@${version}`,
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
