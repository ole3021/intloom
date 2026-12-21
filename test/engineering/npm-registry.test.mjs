import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { test } from "node:test";
import timers from "node:timers/promises";
import { lookupRegistry } from "../../.github/scripts/npm-registry.mjs";
import { verifyPublished } from "../../.github/scripts/publish-npm.mjs";
import { verificationTimeout } from "../../.github/scripts/verify-npm-install.mjs";
import { npm } from "../e2e/npm/fixtures/npm.mjs";

const registry = "https://registry.example";
const name = "@intloom/loom-sdk";
const version = "0.4.0";

test("archive consumers retry only an interrupted install within its original budget", (t) => {
  let elapsed = 0;
  t.mock.method(Date, "now", () => elapsed);
  const warn = t.mock.method(console, "warn", () => {});
  let error;
  let duration = 30_000;
  const run = t.mock.method(childProcess, "execFileSync", (_bin, args) => {
    assert.ok(args.includes("--ignore-scripts"));
    elapsed += duration;
    throw error;
  });
  for (const [command, code, attempts] of [
    ["install", "ECONNRESET", 2],
    ["install", "ETIMEDOUT", 2],
    ["install", "EAI_AGAIN", 2],
    ["install", "EINTEGRITY", 1],
    ["install", "E404", 1],
    ["install", "EBADENGINE", 1],
    ["install", "E401", 1],
    ["pack", "ECONNRESET", 1],
  ]) {
    run.mock.resetCalls();
    error = Object.assign(new Error(code), {
      stderr: `npm error code ${code}\n`,
    });
    assert.throws(
      () => npm(".", {}, [command]),
      (reason) => reason === error,
    );
    assert.deepEqual(
      run.mock.calls.map((call) => call.arguments[2].timeout),
      [120_000, 90_000].slice(0, attempts),
    );
  }
  run.mock.resetCalls();
  duration = 120_000;
  error = Object.assign(new Error("timeout"), {
    stderr: "npm ERR! code ETIMEDOUT\n",
  });
  assert.throws(
    () => npm(".", {}, ["install"]),
    (reason) => reason === error,
  );
  assert.equal(run.mock.callCount(), 1);
  assert.equal(warn.mock.callCount(), 3);
});

test("each installation and smoke check uses only its remaining time", (t) => {
  let now = 0;
  t.mock.method(Date, "now", () => now);
  assert.equal(verificationTimeout(), 180_000);
  assert.equal(verificationTimeout(600_000), 180_000);
  now = 599_970;
  assert.equal(verificationTimeout(600_000), 30);
  now = 600_000;
  assert.throws(() => verificationTimeout(600_000), /deadline expired/);
});

function registryClock(t) {
  let elapsed = 0;
  t.mock.method(console, "log", () => {});
  t.mock.method(Date, "now", () => elapsed);
  t.mock.method(timers, "setTimeout", async (ms) => {
    elapsed += ms;
  });
  return () => elapsed;
}

test("rehearsals retain older pinned versions and accept a package without a latest tag", async (t) => {
  const history = {
    name,
    "dist-tags": { bootstrap: "0.0.0" },
    versions: { "0.0.0": { version: "0.0.0" }, [version]: { version } },
  };
  const request = t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, `${registry}/${encodeURIComponent(name)}`);
    return Response.json(history);
  });
  assert.deepEqual(await lookupRegistry(registry, name), history);
  request.mock.mockImplementation(async () =>
    Response.json({ ...history, name: "unexpected" }),
  );
  await assert.rejects(lookupRegistry(registry, name), /invalid metadata/);
});

test("npm metadata can appear minutes after acceptance", async (t) => {
  const elapsed = registryClock(t);
  t.mock.method(globalThis, "fetch", async () =>
    elapsed() < 120_000
      ? new Response(null, { status: 404 })
      : Response.json({ version }),
  );
  assert.equal(await lookupRegistry(registry, name, version), undefined);
  assert.equal(
    (await lookupRegistry(registry, name, version, version)).version,
    version,
  );
  assert.ok(elapsed() >= 120_000);
});

test("npm readback retries rate limits, server errors and stale distribution tags", async (t) => {
  const elapsed = registryClock(t);
  const responses = [
    new Response(null, { status: 429, headers: { "Retry-After": "90" } }),
    new Response(null, { status: 503 }),
    Response.json({ version: "0.3.0" }),
    Response.json({ version }),
  ];
  t.mock.method(globalThis, "fetch", async () => responses.shift());
  assert.equal(
    (await lookupRegistry(registry, name, "latest", version)).version,
    version,
  );
  assert.ok(elapsed() >= 90_000);
});

test("npm visibility timeout identifies the package and permanent errors fail immediately", async (t) => {
  const elapsed = registryClock(t);
  const request = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 403 }),
  );
  await assert.rejects(
    lookupRegistry(registry, name, version),
    /loom-sdk@0\.4\.0 failed: HTTP 403/,
  );
  assert.equal(elapsed(), 0);
  request.mock.mockImplementation(
    async () => new Response(null, { status: 404 }),
  );
  await assert.rejects(
    lookupRegistry(registry, name, version, version),
    /Timed out reading @intloom\/loom-sdk@0\.4\.0.*404/,
  );
  assert.equal(elapsed(), 600_000);
});

test("publish verification waits for metadata, provenance and a fresh install", async (t) => {
  const elapsed = registryClock(t);
  const origin = "https://registry.npmjs.org";
  const sha = "a".repeat(40);
  const digest = Buffer.from("archive");
  const integrity = `sha512-${digest.toString("base64")}`;
  const pkg = { name, version, group: "libraries", integrity };
  const url = `${origin}/-/npm/v1/attestations/${encodeURIComponent(name)}@${version}`;
  const ready = { name, version, dist: { integrity, attestations: { url } } };
  const statement = {
    predicate: {
      buildDefinition: {
        externalParameters: {
          workflow: {
            repository: "https://github.com/ole3021/intloom",
            ref: "refs/heads/main",
            path: ".github/workflows/release.yml",
          },
        },
        resolvedDependencies: [{ digest: { gitCommit: sha } }],
      },
    },
    subject: [{ digest: { sha512: digest.toString("hex") } }],
  };
  const routes = new Map([
    [
      `${origin}/${encodeURIComponent(name)}/${version}`,
      [
        new Response(null, { status: 404 }),
        Response.json({ name, version, dist: { integrity } }),
        Response.json(ready),
      ],
    ],
    [
      `${origin}/${encodeURIComponent(name)}/latest`,
      [Response.json({ name, version: "0.3.0" }), Response.json(ready)],
    ],
    [
      url,
      [
        new Response(null, { status: 404 }),
        new DOMException("request timed out", "TimeoutError"),
        Response.json({ attestations: [] }),
        Response.json({
          attestations: [
            {
              predicateType: "https://slsa.dev/provenance/v1",
              bundle: {
                dsseEnvelope: {
                  payload: Buffer.from(JSON.stringify(statement)).toString(
                    "base64",
                  ),
                },
              },
            },
          ],
        }),
      ],
    ],
  ]);
  t.mock.method(globalThis, "fetch", async (request) => {
    const response = routes.get(request)?.shift();
    assert.ok(response, `Unexpected request: ${request}`);
    if (response instanceof Error) throw response;
    return response;
  });
  const install = t.mock.fn(async (received, registry, { deadline }) => {
    assert.deepEqual(received, pkg);
    assert.equal(registry, origin);
    assert.equal(deadline, 600_000);
    if (install.mock.callCount() === 0)
      throw Object.assign(new Error("Tarball is not visible"), {
        cmd: `npm install ${name}@${version}`,
        stderr: "npm error code E404\n",
      });
  });

  await verifyPublished(pkg, sha, install);
  assert.equal(install.mock.callCount(), 2);
  assert.ok([...routes.values()].every((responses) => responses.length === 0));
  assert.equal(elapsed(), 24_000);
});

test("post-publish verification shares a deadline and rejects content conflicts immediately", async (t) => {
  const elapsed = registryClock(t);
  const pkg = { name, version, integrity: "sha512-tested" };
  const url = `https://registry.npmjs.org/-/npm/v1/attestations/${name}@${version}`;
  const ready = {
    name,
    version,
    dist: { integrity: pkg.integrity, attestations: { url } },
  };
  const install = t.mock.fn();
  const request = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ name, version, dist: { integrity: "different" } }),
  );
  await assert.rejects(
    verifyPublished(pkg, "a".repeat(40), install),
    /Registry content differs/,
  );
  assert.equal(elapsed(), 0);

  request.mock.mockImplementation(async (requestUrl) => {
    if (requestUrl === url || elapsed() < 570_000)
      return new Response(null, { status: 404 });
    return Response.json(ready);
  });
  await assert.rejects(
    verifyPublished(pkg, "a".repeat(40), install),
    /provenance.*HTTP 404/,
  );
  assert.equal(elapsed(), 600_000);
  assert.equal(install.mock.callCount(), 0);
});
