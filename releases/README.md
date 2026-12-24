# Publishing npm packages

After merging the versions and release notes, run [**Release · Verify and Publish**](https://github.com/ole3021/intloom/actions/workflows/release.yml) on `main`. One run verifies the merge, publishes the planned npm packages, creates their GitHub Releases, deploys the website and reports the result.

Feature PRs can merge without a version bump. Each public package has its own stable `major.minor.patch` version. Prepare the versions and release notes together when the batch is ready.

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

`CI · Quick Checks` runs [fast checks](../docs/maintainers/development.md#pull-requests-and-releases) on PRs and pushes to `main`. The product job checks types, builds and inspects the archives and exercises core behavior on Linux. It has no publishing permissions. A merge can trigger [website deployment](../apps/site/README.md#deployment) when all public versions are available.

`CI · Full Regression` runs [complete regression tests](../docs/maintainers/development.md#full-regression) on a schedule, by manual dispatch or as part of a release. It prepares Linux archives with `--pack-only` and tests those same files on every selected platform. On macOS, `--defer-consumers` runs the workspace tests and packs the results for comparison. Standalone regression runs have read-only repository permissions and never trigger deployment or publishing.

1. Require a PR, an up-to-date branch and **Merge checks** on `main`. Restrict the `npm` environment to `main`.
2. For a new package, have a maintainer publish an initial placeholder under a tag such as `bootstrap`, leaving `latest` for the first release.
3. Configure every public package's [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) for GitHub Actions, repository `ole3021/intloom`, workflow filename `release.yml`, environment `npm` and direct `npm publish` permission. This applies to the three libraries, CLI, launcher and public Loom packages. npm checks the calling workflow even though `publish-package.yml` contains the upload job. Each new configuration must complete its first successful publish within two days or it expires.
4. Configure the [website deployment secrets](../apps/site/README.md#deployment) in the repository. The release checks for both values before regression. Cloudflare validates the credentials and their permissions during deployment.
5. Keep the repository variable `NPM_PUBLISH_ENABLED` unset until publishing has been authorized and every package in the release is ready. Set it to `true` to enable publishing.

For example, to inspect and add the trusted publisher for the CLI:

```sh
npm trust list @intloom/cli
npm trust github @intloom/cli --repo ole3021/intloom --file release.yml --env npm --allow-publish
```

## Publish a batch

1. Merge the version and release notes PR.
2. In Actions, open **Release · Verify and Publish**. Choose `main`, leave **Platforms** at **Linux + macOS** or select **Linux** for Linux-only verification, then click **Run workflow**. **This authorizes publication** once checks and any required environment approvals pass.
3. Keep `main` at that commit until deployment completes. Follow the jobs and **Release summary** in the same run.

The workflow pins the selected merge, checks versions and release notes, and waits up to 20 minutes for the matching push's quick checks. If these checks pass and the plan is empty, the run succeeds with **No npm packages to publish**. It skips full regression, artifact preparation, publication and website deployment. For a website-only retry, use [Deploy · Website](../apps/site/README.md#deployment).

When packages are planned, the workflow runs a fresh regression, rebuilds the candidate, compares its checksums with the tested files and checks tag baselines and exact dependencies against published GitHub Releases. A failed check, changed baseline or mismatch stops publication. The workflow checks `main` again before each new upload and before deployment.

Each selected package runs **Shared · Publish npm Package** with the same verified `npm-candidate` artifact. Its dependency check waits for the planned direct and transitive dependencies to have completed GitHub Releases at the same commit. When both CLI packages are scheduled, the launcher waits for the CLI release and checks its own pinned CLI version on npm. The wait stops after 20 minutes without another required release or 60 minutes total. Drafts do not count. A required release pointing at a different commit fails the check immediately.

The OIDC upload job ends when npm accepts the archive. A separate read-only job waits for the exact version, `latest` and provenance to become visible and then installs the published package. These checks share a ten-minute retry budget for propagation delays and transient registry failures. Conflicting content, provenance or access errors fail immediately. Finally, a write-enabled job creates `<full package name>@<version>` as the Git tag and GitHub Release title and attaches the archive and manifest. After all packages succeed, the workflow deploys the website build tested by this run and verifies the live site.

## Recover a failed release

Check **Release summary** and the first failed job. The tested archives, candidate and website build are retained for 30 days.

- **Temporary failure:** For runner capacity, network or deployment errors, use **Re-run failed jobs** in the original run while `main` is unchanged. If the matching push's quick checks failed, retry those checks first.
- **Publishing failed:** Check npm and GitHub Releases for each planned version before retrying. An existing npm version with matching integrity can resume verification or GitHub Release creation. Conflicting content, mismatched tags and expired artifacts stop the release. Never move `latest` backwards.
- **Only the website failed:** Leave published npm versions in place. If the workflow needs a code fix, re-running failed jobs uses the old workflow revision. Merge the fix and check the new `main` deployment, or [deploy the website independently](../apps/site/README.md#deployment) from a verified Quick Checks build on the current `main`.

If `main` advances during publication, review the remaining plan at the new head. Prepare any needed version changes through a PR and start a fresh release only for outstanding packages.
