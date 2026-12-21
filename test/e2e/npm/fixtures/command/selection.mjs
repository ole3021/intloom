// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: Runs independently against packaged CLI archives.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { promisify } from "node:util";
import { npm } from "../npm.mjs";
import { built } from "./consumer.mjs";

export async function verifySelection(t, installation) {
  const name = "@fixture/command-selection";
  const prefix = join(installation.scratch, "registry-prefix");
  const requests = [],
    versions = {},
    archives = new Map();
  const server = createServer((req, res) => {
    const route = decodeURIComponent(req.url);
    requests.push(route);
    if (route === `/${name}`) {
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          name,
          "dist-tags": { latest: "2.0.0", stable: "1.0.0" },
          versions,
        }),
      );
    } else if (archives.has(route)) res.end(archives.get(route));
    else {
      res.writeHead(404);
      res.end("{}");
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  const env = {
    ...installation.env,
    npm_config_prefix: prefix,
    npm_config_registry: url,
    npm_config_tag: "stable",
    npm_config_fetch_retries: "0",
    npm_config_cache: join(installation.scratch, "registry-cache"),
  };
  const { args, call, outcome, dataDir } = installation.instance(
    t,
    "registry",
    env,
  );
  for (const version of ["1.0.0", "2.0.0", "3.0.0"]) {
    const parent = join(installation.scratch, `registry-${version}`);
    mkdirSync(parent);
    const dir = built(
      parent,
      name,
      "code",
      `export default {kind:"code",fn:()=>${JSON.stringify(version)}};`,
      version === "3.0.0" ? { usage: "project" } : {},
      version,
    );
    const [packed] = JSON.parse(
      npm(dir, installation.env, [
        "pack",
        "--json",
        "--pack-destination",
        parent,
      ]),
    );
    const endpoint = `/tar/${version}.tgz`;
    archives.set(endpoint, readFileSync(join(parent, packed.filename)));
    versions[version] = {
      name,
      version,
      dist: { tarball: url + endpoint, integrity: packed.integrity },
    };
  }
  const exec = promisify(execFile);
  const run = async (target) => {
    const { stdout } = await exec(installation.cli, args(["run", target]), {
      env,
      cwd: installation.runtime,
      timeout: 30_000,
    });
    return outcome(JSON.parse(stdout).runId).value;
  };
  assert.deepEqual(call(["loom", "list"]).result, []);
  call(["loom", "info", name], 1);
  call(["run", "--package", name], 1);
  assert.deepEqual(requests, []);
  assert.deepEqual(call(["runs"]).result.entries, []);
  assert.equal(await run(name), "1.0.0");
  assert.ok(requests.includes("/tar/1.0.0.tgz"));
  requests.length = 0;
  assert.equal(await run(name), "1.0.0");
  assert.equal(await run(`${name}@1.0.0`), "1.0.0");
  assert.deepEqual(requests, []);
  assert.equal(await run(`${name}@2.0.0`), "2.0.0");
  assert.ok(requests.includes("/tar/2.0.0.tgz"));
  assert.equal(existsSync(join(prefix, "lib/node_modules", name)), false);
  const installations = () => call(["loom", "versions", name]).result;
  const installed = installations();
  assert.deepEqual(
    installed.map((row) => [row.version, row.default, row.store.status]),
    [
      ["2.0.0", false, "ready"],
      ["1.0.0", true, "ready"],
    ],
  );
  for (const row of installed)
    assert.ok(row.directory.startsWith(`${join(dataDir, "packages")}/`));
  const info = (target) => call(["loom", "info", target]).result.loom;
  assert.equal(info(name).version, "1.0.0");
  assert.equal(info(`${name}@2.0.0`).source, "managed");
  requests.length = 0;
  assert.equal(
    call(["loom", "install", `${name}@2.0.0`]).result.default,
    false,
  );
  assert.equal(call(["loom", "use", `${name}@2.0.0`]).result.default, true);
  assert.equal(await run(name), "2.0.0");
  assert.equal(await run(`${name}@1.0.0`), "1.0.0");
  assert.equal(info(name).version, "2.0.0");
  call(["loom", "remove", `${name}@2.0.0`], 1);
  assert.deepEqual(call(["loom", "remove", `${name}@1.0.0`]).result, {
    name,
    version: "1.0.0",
  });
  assert.equal(installations().length, 1);
  assert.equal(existsSync(installed[1].directory), false);
  call(["run", "--package", `${name}@1.0.0`], 1);
  assert.deepEqual(requests, []);

  const project = join(installation.scratch, "python-project");
  mkdirSync(project);
  call(["init", project]);
  await assert.rejects(
    exec(
      installation.cli,
      args(["project", "add", "@fixture/missing", "--project", project]),
      {
        env,
        cwd: installation.runtime,
        timeout: 30_000,
      },
    ),
    (error) => JSON.parse(error.stdout).error.details.code === "E404",
  );
  assert.deepEqual(
    call(["project", "list", "--project", project]).result.looms,
    [],
  );
  const { stdout } = await exec(
    installation.cli,
    args(["project", "add", `${name}@^3`, "--project", project]),
    { env, cwd: installation.runtime, timeout: 30_000 },
  );
  assert.equal(JSON.parse(stdout).result.status, "added");
  assert.ok(requests.includes("/tar/3.0.0.tgz"));
  requests.length = 0;
  const [entry] = call(["project", "status", "--project", project]).result
    .looms;
  assert.equal(entry.source, "npm-global");
  assert.equal(entry.version, "3.0.0");
  assert.equal(entry.ready, true);
  assert.equal(
    entry.info.loom.directory,
    join(prefix, "lib/node_modules", name),
  );
  assert.equal(existsSync(join(project, "node_modules")), false);
  assert.equal(existsSync(join(project, "package.json")), false);
  assert.equal(existsSync(join(project, "package-lock.json")), false);
  assert.equal(
    outcome(call(["run", "--package", name, "--project", project]).runId).value,
    "3.0.0",
  );
  assert.equal(info(name).version, "2.0.0");
  assert.match(
    call(["project", "add", `${name}@^4`, "--project", project], 1).error
      .message,
    /does not match/,
  );
  assert.equal(
    call(["project", "list", "--project", project]).result.looms[0].range,
    "^3",
  );
  call(["project", "remove", name, "--project", project]);
  assert.ok(existsSync(entry.info.loom.directory));
  const other = join(installation.scratch, "another-project");
  mkdirSync(other);
  call(["init", other]);
  call(["project", "add", name, "--project", other]);
  assert.equal(
    call(["project", "list", "--project", other]).result.looms[0].source,
    "npm-global",
  );
  assert.deepEqual(requests, []);
}
