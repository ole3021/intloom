import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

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
    timeout: 180_000,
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
        timeout:
          deadline === undefined
            ? options.timeout
            : Math.max(1, Math.min(options.timeout, deadline - Date.now())),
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
      const cli = async (...args) =>
        (
          await exec(join(cwd, "node_modules/.bin/intloom"), args, options)
        ).stdout.trim();
      assert.equal(
        await cli("--version"),
        name === "intloom" ? pkg.dependencies["@intloom/cli"] : version,
      );
      assert.match(await cli("--help"), /init.*check.*build/);
      await cli("init", "greeting");
      const sdk = "@intloom/loom-sdk";
      assert.equal(
        read("greeting/package.json").dependencies[sdk],
        read("node_modules/@intloom/cli/package.json").dependencies[sdk],
      );
      await install(join(cwd, "greeting"));
      assert.equal(
        read(`greeting/node_modules/${sdk}/package.json`).version,
        read("greeting/package.json").dependencies[sdk],
      );
      await cli("check", "greeting");
      await cli("build", "greeting");
      const data = ["--data-dir", join(cwd, "data")];
      try {
        const receipt = JSON.parse(
          await cli(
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
        await cli("kernel", "stop", "--force", ...data);
      }
    } else {
      await exec(
        process.execPath,
        ["--input-type=module", "-e", `await import(${JSON.stringify(name)})`],
        options,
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
