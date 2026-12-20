# Independent V2 capability archives

This directory contains nine local capability archives and four matching framework archives. `inventory.json` records every archive's identity, size, files and SHA-256. No archive is publicly published. Use the archives as delivered; source-tree links are not required.

## Original and Skill consumers

Extract the chosen archive into an empty directory and install its declared dependencies:

```sh
mkdir capability
tar -xzf /absolute/archive.tgz -C capability --strip-components=1
cd capability
npm install --ignore-scripts --no-audit --no-fund
```

Read the package README, create the input JSON and its absolute workspace/log directories, and invoke `node bin/run.mjs --input input.json` for Original or `node scripts/run.mjs --input input.json` for Skill. To install the Skill for Codex discovery, place the entire extracted directory in a supported skill location with the name from its `SKILL.md`. Direct script use and automatic Skill discovery are distinct checks.

Only case C needs `playwright-core` (1.65.2). It also needs a locally installed Chromium-compatible browser. Supply its absolute executable path using `browserPath` in input if the default macOS Brave path does not apply. Installing `playwright-core` does not install a browser.

## Loom consumers

Create a fresh consumer project. Install the chosen Loom archive with CLI 0.6.0 and override the unpublished workspace dependencies to the supplied local framework archives. For example, use this `package.json`, replacing the absolute archive paths:

```json
{
  "name": "v2-independent-consumer",
  "private": true,
  "type": "module",
  "dependencies": {
    "@professional-v2/parallel-agent-engineering-loom": "file:/absolute/distribution/professional-v2-parallel-agent-engineering-loom-1.0.0.tgz",
    "@intloom/cli": "file:/absolute/distribution/framework/intloom-cli-0.6.0.tgz"
  },
  "overrides": {
    "@intloom/loom-sdk": "file:/absolute/distribution/framework/intloom-loom-sdk-0.6.0.tgz",
    "@intloom/compiler": "file:/absolute/distribution/framework/intloom-compiler-0.6.0.tgz",
    "@intloom/kernel": "file:/absolute/distribution/framework/intloom-kernel-0.6.0.tgz"
  }
}
```

Run `npm install --ignore-scripts --no-audit --no-fund`. The archives provide the exact framework versions; other declared dependencies may require network/package-cache access. Then invoke the installed CLI without relying on a global developer CLI:

```sh
./node_modules/.bin/intloom run ./node_modules/@professional-v2/parallel-agent-engineering-loom --input-file input.json --work-dir /absolute/project --data-dir /absolute/kernel-data --json
./node_modules/.bin/intloom result RUN_ID --data-dir /absolute/kernel-data --json
```

The first command accepts a Run and returns its identifier. A result may initially be `not-ready`. Keep the isolated Kernel data directory for state/history. Read the selected package README for case-specific use. Case C also requires the browser/dependency described above.

## Verification scope

`archive-verification.json` checks all archived resource hashes, manifests, dependencies and absence of shipped symlinks or private runtime material. This is deterministic packaging evidence, not a real model task, independent installation, automatic Skill discovery, or successful professional acceptance. Those results are recorded separately by the experiment coordinator.
