# Publishing npm packages

Each public package has its own stable `major.minor.patch` version. Use the package's `package.json` and add `releases/npm/<full package name>/<version>.md` in the same PR. For example, a Meeting Notes release uses `releases/npm/@intloom/meeting-notes/2.0.0.md`. Describe the user-visible changes, prerequisites and any migration steps.

| GitHub Actions workflow | npm trusted publisher filename | Packages |
| --- | --- | --- |
| Publish · Libraries | `release.yml` | `@intloom/loom-sdk`, `@intloom/compiler`, `@intloom/kernel` |
| Publish · Looms | `loom-release.yml` | Public Looms in `examples/` |
| Publish · CLI | `cli-release.yml` | `@intloom/cli` and the `intloom` launcher |

## Prepare a PR

1. Increase the version for each changed delivery, including its packaged README, resources and Skills. A change confined to tests, website documentation or private examples does not require an npm version. Public Looms use `examples/<name>/package.json`, `name: "@intloom/<name>"`, `private: false` and `publishConfig.access: "public"`. Keep the Trip Planner examples private.
2. Review dependencies. Bun resolves `workspace:*` to the current workspace version when packing. Previously published packages keep their exact dependencies. To deliver a Kernel fix through `npm install -g intloom`, release Kernel, increase the CLI version, then update `apps/cli/launcher/package.json` with that exact CLI dependency and its own new version. `intloom --version` reports the CLI implementation version. Looms select their SDK version in their own dependencies.
3. Update `bun.lock` with `bun install` if workspace metadata changed. Prepare the workspace binaries as described in [development](../docs/maintainers/development.md#commands).
4. Check the release list against the PR base, then build and rehearse the candidate. The default base is `origin/main`. Use an empty directory for every preparation.

```sh
bun run release:prepare --base origin/main --plan-only
INTLOOM_ARCHIVES_DIR=.release/local-check bun run release:prepare --base origin/main
bun run release:rehearse .release/local-check
```

Local preparation runs `bun run verify:product` with fresh Turbo tasks, including installed archive tests. Run `bun run verify:site` for website changes. The rehearsal serves candidate archives over a read-only loopback registry. It reads npm for existing versions and dependencies and checks clean installs and upgrades. Neither command uploads packages. A candidate prepared from a dirty checkout has a null commit and cannot be published by Actions.

## CI and first-time setup

`CI · Verify` runs on PRs to `main` and pushes to `main`. [Change detection](../docs/maintainers/development.md#commands) selects the required jobs. Product PRs build the test merge on Linux and macOS, compare archive checksums and test the Linux candidate on both platforms. Node 22.22, 24.0 and 26.0 cover libraries and CLI engine rejection. Node 26.4 and 26.13 cover complete CLI and Loom installations. Website changes also run browser tests.

CI uses `release:prepare --defer-consumers` to run `verify:workspace` and pack the resulting builds on each platform. The separate consumer jobs install the Linux candidate as soon as it is available. The rehearsal waits for both platforms and compares their checksums. All these jobs are required for full product verification. `--pack-only` rebuilds the public packages for comparison on `main` and skips the workspace tests.

On `main`, CI checks that the successful PR tested the same source tree and npm release plan. If no version is scheduled, that check is enough for the product path. For a release, CI builds fresh Linux archives from the actual `main` commit, compares their digests with the PR candidate, and rehearses installation and upgrades of the rebuilt archives. If PR evidence is missing or differs, CI runs the full product checks on `main`. Website checks still run whenever website inputs change.

1. Require a PR, an up-to-date branch and **Merge checks** on `main`. Restrict the `npm` environment to `main`.
2. For a new package, have a maintainer publish an initial placeholder under a tag such as `bootstrap`, leaving `latest` for the first release.
3. Configure each package's [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) for `ole3021/intloom`, the calling filename in the table and environment `npm`. These workflows require direct `npm publish` permission (`--allow-publish` in the npm CLI). Each new configuration must complete its first successful publish within two days or it expires.
4. Keep the repository variable `NPM_PUBLISH_ENABLED` unset until the release has been authorized and every package is ready. Setting it to `true` enables automatic publishing and manual recovery.

After a merged PR passes CI on `main`, the three publishers select their planned packages from the `npm-candidate` artifact. Each calls `Shared · Publish npm package` once per selected package. Each package waits for its selected dependencies to finish. The OIDC upload job ends when npm accepts the archive. A separate read-only job waits for the exact version, `latest` and provenance to become visible and then installs the published package. These checks share a ten-minute retry budget for propagation delays and transient registry failures. Conflicting content, provenance or access errors fail immediately. Finally, a write-enabled job creates `<full package name>@<version>` as the Git tag and GitHub Release title and attaches the archive and manifest. [Website deployment](../apps/site/README.md#deployment) waits for these releases when the same change includes a website build.

When both CLI packages are scheduled, the launcher starts after the CLI's GitHub Release is complete. Each dependency check tracks the planned direct and transitive dependencies of that package. Website deployment tracks the entire plan. Each wait stops after 20 minutes without another required release or 60 minutes total. Drafts do not count. A required release pointing at a different commit fails the check immediately.

## Recover a failed release

Use the original publishing run's **Re-run failed jobs** first. For one package, dispatch its publishing workflow on `main` with the successful **CI** `run_id` and the package name without a version. Restore failed dependencies first. CI retains candidates for 30 days.

An existing npm version with matching integrity can resume verification or GitHub Release creation. Conflicting content, mismatched tags and expired artifacts stop the release. Uploading new bytes requires the workflow SHA to match the verified commit so npm provenance identifies the correct source. If `main` advanced before the publishing workflow started, review the pending changes and prepare a fresh version through a PR. Never move `latest` backwards.
