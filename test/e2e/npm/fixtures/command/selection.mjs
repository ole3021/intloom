// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: Runs independently against packaged CLI archives.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readFileSync } from "node:fs";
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
  const { args, call, outcome } = installation.instance(t, "registry", env);
  for (const version of ["1.0.0", "2.0.0"]) {
    const parent = join(installation.scratch, `registry-${version}`);
    mkdirSync(parent);
    const dir = built(
      parent,
      name,
      "code",
      `export default {kind:"code",fn:()=>${JSON.stringify(version)}};`,
      {},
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
  assert.equal(call(["loom", "info", name]).result.loom.version, "2.0.0");
  assert.equal(await run(`${name}@1.0.0`), "1.0.0");
  assert.equal(call(["loom", "info", name]).result.loom.version, "1.0.0");
}
