// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: GitHub Actions supplies the running workflow identity.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { readCandidate } from "./npm-candidate.mjs";
import {
  lookupRegistry,
  readRegistryJson,
  registryWaitMs,
  waitForRegistry,
} from "./npm-registry.mjs";
import { pendingInstall, verifyInstall } from "./verify-npm-install.mjs";

const registry = "https://registry.npmjs.org";
const provenanceType = "https://slsa.dev/provenance/v1";
const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" }).trim();

export function assertPublished(pkg, metadata) {
  assert.equal(metadata.name, pkg.name);
  assert.equal(metadata.version, pkg.version);
  assert.equal(
    metadata.dist?.integrity,
    pkg.integrity,
    `Registry content differs: ${pkg.name}@${pkg.version}`,
  );
}

export async function needsUpload(pkg, lookup) {
  const { name, version } = pkg;
  const existing = await lookup(name, version);
  if (existing) assertPublished(pkg, existing);
  const latest = await lookup(name, "latest");
  if (latest) {
    assert.match(latest.version, /^\d+\.\d+\.\d+$/);
    if (latest.version === version) {
      assertPublished(pkg, latest);
      return false;
    }
    if (!existing)
      assert.ok(
        version.localeCompare(latest.version, "en", { numeric: true }) > 0,
        `Refusing to downgrade ${name}@latest`,
      );
  }
  return !existing;
}

export async function publishPackage(pkg, lookup, upload) {
  const { name, version } = pkg;
  if (!(await needsUpload(pkg, lookup))) {
    console.log(`Already published: ${name}@${version}`);
    return;
  }
  await upload();
}

export async function checkDependencies(
  pkg,
  packages,
  sha,
  releaseCommit,
  lookup,
) {
  const deadline = Date.now() + 15 * 60_000;
  for (const [name, version] of Object.entries(pkg.dependencies)) {
    const dependency = packages.find(
      (p) => p.publish && p.name === name && p.version === version,
    );
    if (dependency) {
      const tag = `${name}@${version}`;
      console.log(`Waiting for verified release ${tag}`);
      while (true) {
        const ready = await releaseCommit(tag);
        if (ready) {
          assert.equal(ready, sha, `Unexpected release commit for ${tag}`);
          break;
        }
        assert.ok(Date.now() < deadline, `Dependency did not finish: ${tag}`);
        await delay(15_000);
      }
    }
    const installed = await lookup(name, version, version);
    if (dependency) assertPublished(dependency, installed);
    else
      assert.equal(
        installed?.version,
        version,
        `Missing dependency ${name}@${version}`,
      );
  }
}

export function checkProvenance(pkg, sha, attestations) {
  const entry = attestations.find((a) => a.predicateType === provenanceType);
  assert.ok(entry, `Missing npm provenance for ${pkg.name}`);
  const statement = JSON.parse(
    Buffer.from(entry.bundle.dsseEnvelope.payload, "base64"),
  );
  const definition = statement.predicate.buildDefinition;
  const workflow = definition.externalParameters.workflow;
  const filename = {
    libraries: "release.yml",
    looms: "loom-release.yml",
    cli: "cli-release.yml",
  }[pkg.group];
  assert.equal(workflow.repository, "https://github.com/ole3021/intloom");
  assert.equal(workflow.ref, "refs/heads/main");
  assert.equal(workflow.path, `.github/workflows/${filename}`);
  assert.ok(
    definition.resolvedDependencies.some((d) => d.digest.gitCommit === sha),
    "Provenance commit mismatch",
  );
  const digest = Buffer.from(
    pkg.integrity.slice("sha512-".length),
    "base64",
  ).toString("hex");
  assert.ok(
    statement.subject.some((s) => s.digest.sha512 === digest),
    "Provenance digest mismatch",
  );
}

export async function verifyPublished(pkg, sha, install = verifyInstall) {
  const { name, version } = pkg;
  const label = `${name}@${version}`;
  const deadline = Date.now() + registryWaitMs;
  const published = await lookupRegistry(registry, name, version, version, {
    deadline,
    pending(metadata) {
      assertPublished(pkg, metadata);
      if (!metadata.dist.attestations?.url)
        return "provenance URL is not visible";
    },
  });
  const url = published.dist.attestations.url;
  assert.ok(
    typeof url === "string" &&
      url.startsWith(`${registry}/-/npm/v1/attestations/`),
    `Unexpected npm provenance URL for ${label}`,
  );
  console.log(`Registry metadata available: ${label}`);

  await lookupRegistry(registry, name, "latest", undefined, {
    deadline,
    waitForMissing: true,
    pending(metadata) {
      assert.match(metadata.version, /^\d+\.\d+\.\d+$/);
      const order = metadata.version.localeCompare(version, "en", {
        numeric: true,
      });
      if (order < 0)
        return `latest is still ${metadata.version}, expected ${version}`;
      if (order === 0) assertPublished(pkg, metadata);
    },
  });

  const attestations = await readRegistryJson(
    url,
    `${label} provenance`,
    (metadata) => {
      assert.ok(
        Array.isArray(metadata?.attestations),
        `Invalid npm provenance for ${label}`,
      );
      return metadata.attestations.some(
        (entry) => entry.predicateType === provenanceType,
      )
        ? { value: metadata.attestations }
        : { reason: "provenance statement is not visible" };
    },
    { deadline },
  );
  checkProvenance(pkg, sha, attestations);
  console.log(`Verified npm provenance: ${label}`);

  await waitForRegistry(
    `${label} installation`,
    async () => {
      try {
        await install(pkg, registry, { deadline });
        return { value: undefined };
      } catch (error) {
        const reason = pendingInstall(error);
        if (!reason) throw error;
        return { reason };
      }
    },
    deadline,
  );
}

if (import.meta.main) {
  const [action, folder, name, group, sha] = process.argv.slice(2);
  const directory = resolve(folder);
  assert.equal(process.env.GITHUB_REPOSITORY, "ole3021/intloom");
  assert.equal(process.env.GITHUB_REF, "refs/heads/main");
  assert.equal(
    execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    sha,
  );
  const packages = readCandidate(directory, sha);
  const pkg = packages.find(
    (p) => p.name === name && p.group === group && p.publish,
  );
  assert.ok(pkg, `Unplanned package: ${name}`);
  const { file, version } = pkg;
  const lookup = (...args) => lookupRegistry(registry, ...args);
  switch (action) {
    case "dependencies": {
      const tag = `${name}@${version}`;
      const refs = execFileSync(
        "git",
        [
          "ls-remote",
          "--tags",
          "origin",
          `refs/tags/${tag}`,
          `refs/tags/${tag}^{}`,
        ],
        { encoding: "utf8" },
      ).trim();
      if (refs)
        assert.equal(
          refs.split("\n").at(-1).split(/\s+/)[0],
          sha,
          `Existing tag conflict: ${tag}`,
        );
      await checkDependencies(
        pkg,
        packages,
        sha,
        (target) =>
          gh(
            "api",
            "--paginate",
            "repos/{owner}/{repo}/releases?per_page=100",
            "--jq",
            `.[] | select(.tag_name == "${target}" and .draft == false) | .target_commitish`,
          ),
        lookup,
      );
      break;
    }
    case "publish":
      await publishPackage(pkg, lookup, () => {
        assert.equal(
          process.env.GITHUB_SHA,
          sha,
          "Publish from the exact verified main revision",
        );
        execFileSync(
          "npm",
          [
            "publish",
            join(directory, file),
            `--registry=${registry}`,
            "--access=public",
            "--tag=latest",
            "--provenance",
            "--ignore-scripts",
          ],
          { stdio: "inherit" },
        );
        console.log(`npm accepted ${name}@${version}`);
      });
      break;
    case "verify":
      await verifyPublished(pkg, sha);
      break;
    default:
      throw new Error(`Unknown release step: ${action}`);
  }
}
