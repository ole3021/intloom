# Publishing npm packages

Feature PRs can merge without a version bump. Each public package has its own stable `major.minor.patch` version. Prepare the versions and release notes together when the batch is ready. Only a manual **Release · Batch** run on `main` can start a new npm release.

| GitHub Actions workflow | npm trusted publisher filename | Packages |
| --- | --- | --- |
| Publish · Libraries | `release.yml` | `@intloom/loom-sdk`, `@intloom/compiler`, `@intloom/kernel` |
| Publish · Looms | `loom-release.yml` | Public Looms in `examples/` |
| Publish · CLI | `cli-release.yml` | `@intloom/cli` and the `intloom` launcher |

## Prepare a batch

Fetch the release tags in a full checkout and inspect the accumulated changes:

```sh
git fetch origin --tags
bun run release:prepare --allow-pending --plan-only
```

The planner compares each package with its highest stable `<full package name>@<version>` tag reachable from `HEAD`. It checks all changes since that tag, including earlier merges. An untagged package is treated as a first release. `--allow-pending` lists unversioned deliveries while allowing development and regression tests to run. `--base <ref>` compares all packages with one revision for local investigation. The release workflow always uses per-package tags.

1. Increase the version in each changed package's `package.json`. Packaged READMEs, resources and Skills count as deliveries. Changes confined to tests, website documentation or private examples do not require an npm version. Public Looms use `examples/<name>/package.json`, `name: "@intloom/<name>"`, `private: false` and `publishConfig.access: "public"`. Keep the Trip Planner examples private.
2. Review dependencies. Bun resolves `workspace:*` to the current workspace version when packing. Previously published packages keep their exact dependencies. To deliver a Kernel fix through `npm install -g intloom`, release Kernel, increase the CLI version, then update `apps/cli/launcher/package.json` with that exact CLI dependency and its own new version. `intloom --version` reports the CLI implementation version. Looms select their SDK version in their own dependencies.
3. Add `releases/npm/<full package name>/<version>.md` for each new version in the same PR. For example, `releases/npm/@intloom/cli/0.8.3.md` describes the CLI release. Include user-visible changes, prerequisites and migration steps. Update `bun.lock` with `bun install` and prepare the [workspace binaries](../docs/maintainers/development.md#local-setup).
4. Check the strict release list, then build and rehearse the candidate. Use an empty directory for every preparation.

```sh
bun run release:prepare --plan-only
INTLOOM_ARCHIVES_DIR=.release/local-check bun run release:prepare
bun run release:rehearse .release/local-check
```

Local preparation runs `bun run verify:product` with fresh Turbo tasks, including installed archive tests. Run `bun run verify:site` for website changes. The rehearsal serves candidate archives over a read-only loopback registry. It reads npm for existing versions and dependencies and checks clean installs and upgrades. Neither command uploads packages. A candidate prepared from a dirty checkout has a null commit and cannot be published by Actions.

## CI and first-time setup

`CI · Verify` runs [fast checks](../docs/maintainers/development.md#pull-requests-and-releases) on PRs and pushes to `main`. The product job checks types, builds and inspects the archives and exercises core behavior on Linux. It has no publishing permissions. A merge can trigger [website deployment](../apps/site/README.md#deployment) when all public versions are available.

`CI · Full` runs [complete regression tests](../docs/maintainers/development.md#full-regression) on a schedule or by manual dispatch. It prepares Linux archives with `--pack-only` and tests those same files on every selected platform. On macOS, `--defer-consumers` runs the workspace tests and packs the results for comparison. Full verification has read-only repository permissions and never triggers deployment or publishing.

1. Require a PR, an up-to-date branch and **Merge checks** on `main`. Restrict the `npm` environment to `main`.
2. For a new package, have a maintainer publish an initial placeholder under a tag such as `bootstrap`, leaving `latest` for the first release.
3. Configure each package's [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) for `ole3021/intloom`, the calling filename in the table and environment `npm`. These workflows require direct `npm publish` permission (`--allow-publish` in the npm CLI). Each new configuration must complete its first successful publish within two days or it expires.
4. Keep the repository variable `NPM_PUBLISH_ENABLED` unset until publishing has been authorized and every package is ready. Setting it to `true` enables manual batches and recovery.

## Publish a batch

1. Merge the version and release notes PR. Confirm that `CI · Verify` succeeded on the resulting `main` push. Check the strict plan at that revision.
2. In Actions, use a successful **CI · Full** run for the current `main` commit. A scheduled Linux run qualifies. For platform-sensitive releases, manually run `both` and require macOS in the next step. A macOS-only run or a run testing an earlier revision cannot authorize a release.
3. Start **Release · Batch** on `main`, enter that full run's numeric ID as `run_id` and select `require_macos` if needed. **This starts publication** once the checks pass. The workflow verifies the revision and coverage, rebuilds the candidate, compares its checksums with the tested files, and checks tag baselines and exact dependencies against published GitHub Releases. A missing bump or release note, a stale result, an empty plan or a mismatch stops the batch.
4. Keep `main` at the verified revision until the publishers start. Use the **Release · Batch** run ID to follow the publishing and deployment summaries. If the head or release baselines change before publication, inspect the new plan and verify the new candidate.

The three publishers select packages from the successful batch's `npm-candidate` artifact. Each calls `Shared · Publish npm package` once per selected package. Each package waits for its selected dependencies to finish. The OIDC upload job ends when npm accepts the archive. A separate read-only job waits for the exact version, `latest` and provenance to become visible and then installs the published package. These checks share a ten-minute retry budget for propagation delays and transient registry failures. Conflicting content, provenance or access errors fail immediately. Finally, a write-enabled job creates `<full package name>@<version>` as the Git tag and GitHub Release title and attaches the archive and manifest.

When both CLI packages are scheduled, the launcher starts after the CLI's GitHub Release is complete. Each dependency check tracks the planned direct and transitive dependencies of that package. Website deployment tracks the entire plan. Each wait stops after 20 minutes without another required release or 60 minutes total. Drafts do not count. A required release pointing at a different commit fails the check immediately.

## Recover a failed release

Use the original publishing run's **Re-run failed jobs** first. For one package, dispatch its publishing workflow on `main` with the successful **Release · Batch** `run_id` and the package name without a version. Restore failed dependencies first. Both the full regression and batch retain their artifacts for 30 days.

An existing npm version with matching integrity can resume verification or GitHub Release creation. Conflicting content, mismatched tags and expired artifacts stop the release. Uploading new bytes requires the workflow SHA to match the verified commit so npm provenance identifies the correct source. If `main` advanced before the publishing workflow started, review the pending changes and prepare a fresh version through a PR. Never move `latest` backwards.
