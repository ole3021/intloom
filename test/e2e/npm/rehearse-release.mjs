import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { readCandidate } from "../../../.github/scripts/npm-candidate.mjs";
import {
  needsUpload,
  publishPackage,
} from "../../../.github/scripts/publish-npm.mjs";
import { lookupRegistry } from "../../../.github/scripts/npm-registry.mjs";
import { verifyInstall } from "../../../.github/scripts/verify-npm-install.mjs";

const folder = resolve(process.argv[2]);
const commit =
  process.argv[3] ??
  JSON.parse(readFileSync(join(folder, "candidate.json"), "utf8")).commit;
const planned = readCandidate(folder, commit).filter((pkg) => pkg.publish);
const pending = new Map(planned.map((pkg) => [pkg.name, pkg]));
const published = new Map();
const tarballs = new Map();
const versions = new Map();
const upgrades = new Map();
const registryURL = "https://registry.npmjs.org";
for (const pkg of planned) {
  // Consumers may pin an SDK or CLI older than the current latest tag.
  const history = await lookupRegistry(registryURL, pkg.name);
  const prior = history?.versions ?? {};
  versions.set(pkg.name, prior);
  const latest = history?.["dist-tags"].latest;
  const upload = await needsUpload(
    pkg,
    (_, ref) => prior[ref === "latest" ? latest : ref],
  );
  if (upload && latest) upgrades.set(pkg.name, latest);
}
const server = createServer((request, response) => {
  const path = decodeURIComponent(request.url.slice(1));
  if (request.method !== "GET") return response.writeHead(405).end();
  if (tarballs.has(path)) return response.end(tarballs.get(path));
  const metadata = published.get(path);
  if (!metadata) {
    // npm resolves unchanged dependencies through the public registry.
    return response
      .writeHead(302, { location: `${registryURL}/${request.url.slice(1)}` })
      .end();
  }
  response.setHeader("content-type", "application/json");
  response.end(
    JSON.stringify({
      name: path,
      "dist-tags": { latest: metadata.version },
      versions: {
        ...versions.get(path),
        [metadata.version]: metadata,
      },
    }),
  );
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const registry = `http://127.0.0.1:${server.address().port}`;
const cache = mkdtempSync(join(tmpdir(), "intloom-rehearsal-cache-"));
try {
  while (pending.size) {
    const pkg = [...pending.values()].find((p) =>
      Object.entries(p.dependencies).every(
        ([name, version]) => pending.get(name)?.version !== version,
      ),
    );
    assert.ok(pkg, `Circular release dependencies: ${[...pending.keys()]}`);
    const { name, version, file, integrity } = pkg;
    const lookup = (key) => published.get(key);
    await publishPackage(pkg, lookup, () => {
      const path = join(folder, file);
      const metadata = JSON.parse(
        execFileSync("tar", ["-xOzf", path, "package/package.json"]),
      );
      tarballs.set(file, readFileSync(path));
      published.set(name, {
        ...metadata,
        dist: { integrity, tarball: `${registry}/${file}` },
      });
    });
    await verifyInstall(pkg, registry, { cache });
    if (upgrades.has(name))
      await verifyInstall(pkg, registry, {
        cache,
        upgradeFrom: upgrades.get(name),
      });
    await publishPackage(pkg, lookup, () =>
      assert.fail(`Duplicate upload for ${name}@${version}`),
    );
    pending.delete(name);
  }
  console.log(
    `Rehearsed ${published.size} npm releases using a read-only loopback registry.`,
  );
} finally {
  server.close();
  rmSync(cache, { recursive: true, force: true });
}
