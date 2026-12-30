// biome-ignore-all lint/suspicious/noTemplateCurlyInString: GitHub Actions expressions are literal YAML values.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import {
  globSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import timers from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { parseDocument } from "yaml";
import { checksFor, failedChecks } from "../../.github/scripts/ci-scope.mjs";
import { requireReleaseWorkflow } from "../../.github/scripts/npm-candidate.mjs";
import { waitForQuickChecks } from "../../.github/scripts/release.mjs";
import { releaseSummary } from "../../.github/scripts/release-summary.mjs";
import {
  releaseSiteTarget,
  siteTarget,
} from "../../.github/scripts/site-target.mjs";
import { packageSources } from "../../scripts/npm-packages.mjs";

function action(name) {
  const url = new URL(
    `../../.github/actions/${name}/action.yml`,
    import.meta.url,
  );
  return parseDocument(readFileSync(url, "utf8")).toJS().runs.steps;
}

const workflows = new URL("../../.github/workflows/", import.meta.url);

function readWorkflow(name) {
  const document = parseDocument(
    readFileSync(new URL(name, workflows), "utf8"),
  );
  assert.deepEqual(document.errors, [], name);
  return document.toJS();
}

test("GitHub actions and repository configuration use valid YAML", () => {
  const cwd = new URL("../../.github/", import.meta.url);
  for (const file of globSync("**/*.{yaml,yml}", {
    cwd,
    exclude: ["workflows/**"],
  })) {
    const document = parseDocument(readFileSync(new URL(file, cwd), "utf8"));
    assert.deepEqual(document.errors, [], file);
  }
});

test("only the manual release runs regression, publishing and production deployment together", () => {
  const names = readdirSync(workflows).sort();
  assert.deepEqual(
    names,
    [
      "full.yml",
      "release.yml",
      "publish-package.yml",
      "site-release.yml",
      "verify.yml",
    ].sort(),
  );
  for (const name of names) {
    const workflow = readWorkflow(name);
    for (const job of Object.values(workflow.jobs)) {
      if (job["runs-on"]) assert.ok(job["timeout-minutes"] > 0, job.name);
      const needs =
        typeof job.needs === "string" ? [job.needs] : (job.needs ?? []);
      for (const dependency of needs) {
        assert.ok(
          workflow.jobs[dependency],
          `${name}: unknown job ${dependency}`,
        );
      }
    }
    if (name === "verify.yml") {
      assert.equal(workflow.name, "CI · Quick Checks");
      assert.deepEqual(workflow.on, {
        pull_request: { branches: ["main"] },
        push: { branches: ["main"] },
        workflow_dispatch: null,
      });
      assert.deepEqual(workflow.permissions, { contents: "read" });
      assert.deepEqual(Object.keys(workflow.jobs).sort(), [
        "automation",
        "checks",
        "scope",
        "site",
        "verify",
      ]);
      for (const job of Object.values(workflow.jobs)) {
        assert.equal(job["runs-on"], "ubuntu-24.04");
        assert.equal(job.strategy, undefined);
      }
      const { verify, automation } = workflow.jobs;
      assert.equal(verify.needs, "scope");
      assert.equal(verify.steps[0].with["fetch-depth"], 0);
      assert.equal(verify.steps.at(-1).run, "bun run verify:quick");
      const { scripts } = JSON.parse(
        readFileSync(new URL("../../package.json", import.meta.url)),
      );
      const quick = scripts["verify:quick"];
      assert.match(quick, /verify:automation/);
      assert.match(quick, /release:prepare --allow-pending --pack-only/);
      assert.match(quick, /typecheck/);
      assert.match(quick, /node --test/);
      assert.doesNotMatch(
        quick,
        /verify:workspace|verify:product|e2e|rehearse/,
      );
      assert.doesNotMatch(
        JSON.stringify(workflow),
        /npm-candidate|macos|rehearse/,
      );
      assert.deepEqual(automation.needs, "scope");
      assert.match(automation.if, /'automation'/);
      assert.equal(automation.steps.at(-1).run, "bun run verify:automation");
      assert.match(
        workflow.concurrency["cancel-in-progress"],
        /github.ref != 'refs\/heads\/main'/,
      );
      assert.equal(
        workflow.jobs.site.steps.at(-1).uses,
        "./.github/actions/verify-site",
      );
      const siteSteps = action("verify-site");
      assert.ok(siteSteps.some((step) => step.run === "bun run verify:site"));
      const site = siteSteps.at(-1);
      assert.equal(site.uses, "actions/upload-artifact@v7");
      assert.equal(site.with.name, "site-dist");
      assert.equal(site.with.path, "apps/site/dist");
      assert.equal(site.with["include-hidden-files"], true);
      assert.equal(site.with["if-no-files-found"], "error");
      assert.equal(site.id, "upload");
      assert.equal(workflow.jobs.checks.name, "Merge checks");
      assert.equal(workflow.jobs.checks.if, "always()");
      assert.equal(
        workflow.jobs.checks.steps.at(-1).run,
        "node .github/scripts/ci-scope.mjs --check",
      );
      const diagnostics = siteSteps.find(
        (step) => step.with?.name === "browser-diagnostics",
      );
      assert.equal(diagnostics.if, "failure()");
      assert.notEqual(diagnostics.with.path, site.with.path);
      assert.deepEqual(
        workflow.jobs.checks.needs.sort(),
        Object.keys(workflow.jobs)
          .filter((key) => key !== "checks")
          .sort(),
      );
    } else if (name === "full.yml") {
      assert.equal(workflow.name, "CI · Full Regression");
      assert.deepEqual(Object.keys(workflow.on).sort(), [
        "schedule",
        "workflow_call",
        "workflow_dispatch",
      ]);
      assert.deepEqual(Object.keys(workflow.on.workflow_call.inputs), [
        "platform",
      ]);
      assert.deepEqual(workflow.on.workflow_call.outputs, {
        archives: { value: "${{ jobs.archives.outputs.id }}" },
        site: { value: "${{ jobs.site.outputs.id }}" },
      });
      assert.deepEqual(
        workflow.on.schedule.map(({ cron }) => cron),
        ["17 18 * * *", "17 19 * * 1,5"],
      );
      assert.deepEqual(workflow.on.workflow_dispatch.inputs.platform.options, [
        "linux",
        "macos",
        "both",
      ]);
      assert.deepEqual(workflow.permissions, { contents: "read" });
      const { archives, linux, macos, rehearse, site } = workflow.jobs;
      assert.equal(
        archives.outputs.id,
        "${{ steps.upload.outputs.artifact-id }}",
      );
      assert.equal(archives.steps.at(-1).id, "upload");
      assert.equal(site.outputs.id, "${{ steps.site.outputs.artifact }}");
      const target = archives.steps.find((step) => step.id === "target");
      assert.match(target.run, /git merge-base --is-ancestor/);
      assert.match(target.run, /refs\/heads\/main/);
      assert.match(target.run, /full-\$PLATFORM-\$VERIFY_SHA/);
      assert.match(target.env.PLATFORM, /17 19 \* \* 1,5.*macos.*linux/);
      assert.equal(
        Object.values(workflow.jobs).filter((job) =>
          job["runs-on"].startsWith("macos"),
        ).length,
        1,
      );
      for (const [id, job] of Object.entries(workflow.jobs)) {
        assert.equal(job.permissions, undefined);
        if (id === "archives") continue;
        assert.equal(job.needs, "archives");
        assert.match(job.steps[0].with.ref, /needs.archives.outputs.sha/);
        if (job === linux || job === site) continue;
        const download = job.steps.find(
          (step) => step.uses === "actions/download-artifact@v8",
        );
        assert.match(download.with.name, /needs.archives.outputs.artifact/);
      }
      for (const id of ["linux", "npm-consumers", "library-consumers"])
        assert.match(workflow.jobs[id].if, /platform != 'macos'/);
      assert.match(linux.steps.at(-1).run, /verify:workspace/);
      assert.match(macos.if, /platform != 'linux'/);
      assert.equal(macos["runs-on"], "macos-26");
      const macSteps = JSON.stringify(macos.steps);
      assert.match(macSteps, /--allow-pending --defer-consumers/);
      assert.match(macSteps, /cmp SHA256SUMS/);
      assert.match(macSteps, /INTLOOM_REQUIRE_ARCHIVES=1/);
      assert.equal(
        macos.steps.filter((step) => step.run === "npm run test:e2e").length,
        2,
      );
      assert.deepEqual(workflow.jobs["npm-consumers"].strategy.matrix.node, [
        "26.4.0",
        "26.13.0",
      ]);
      for (const job of [macos, workflow.jobs["library-consumers"]])
        assert.equal(job.steps.at(-1).uses, "./.github/actions/test-libraries");
      assert.deepEqual(
        action("test-libraries")
          .filter((step) => step.uses)
          .map((step) => step.with["node-version"]),
        ["22.22.0", "24.0.0", "26.0.0"],
      );
      assert.match(rehearse.steps.at(-1).run, /rehearse-release.*VERIFY_SHA/);
      assert.equal(site.steps.at(-1).uses, "./.github/actions/verify-site");
    } else if (name === "release.yml") {
      assert.equal(workflow.name, "Release · Verify and Publish");
      assert.deepEqual(Object.keys(workflow.on), ["workflow_dispatch"]);
      const { inputs } = workflow.on.workflow_dispatch;
      assert.deepEqual(Object.keys(inputs), ["platform"]);
      assert.deepEqual(inputs.platform.options, ["Linux + macOS", "Linux"]);
      assert.equal(inputs.platform.default, "Linux + macOS");
      assert.deepEqual(workflow.permissions, { contents: "read" });
      assert.equal(workflow.concurrency["cancel-in-progress"], false);
      const { check, regression, prepare, publish, deploy, summary } =
        workflow.jobs;
      assert.match(check.steps[0].run, /refs\/heads\/main.*ENABLED/);
      assert.match(check.steps[0].env.ENABLED, /vars\.NPM_PUBLISH_ENABLED/);
      assert.equal(check.steps.at(-1).id, "plan");
      assert.match(check.steps.at(-1).run, /release\.mjs check/);
      assert.equal(
        check.outputs.has_packages,
        "${{ steps.plan.outputs.has_packages }}",
      );
      assert.equal(check.permissions["pull-requests"], "read");
      assert.equal(check.permissions.actions, "read");
      assert.equal(regression.needs, "check");
      assert.equal(regression.if, "needs.check.outputs.has_packages == 'true'");
      assert.equal(regression.uses, "./.github/workflows/full.yml");
      assert.deepEqual(regression.with, {
        platform:
          "${{ inputs.platform == 'Linux + macOS' && 'both' || 'linux' }}",
      });
      assert.equal(prepare.needs, "regression");
      const { steps } = prepare;
      const download = steps.find(
        (step) => step.uses === "actions/download-artifact@v8",
      );
      assert.equal(
        download.with["artifact-ids"],
        "${{ needs.regression.outputs.archives }}",
      );
      assert.equal(download.with["run-id"], undefined);
      const commands = steps.map((step) => step.run).join("\n");
      assert.match(commands, /release\.mjs prepare/);
      assert.match(commands, /release:prepare --pack-only/);
      assert.doesNotMatch(commands, /--allow-pending|--base/);
      assert.match(commands, /cmp SHA256SUMS/);
      assert.deepEqual(
        steps
          .filter((step) => step.uses === "actions/upload-artifact@v7")
          .map((step) => step.with.name),
        ["npm-candidate"],
      );
      assert.equal(
        prepare.outputs.artifact,
        "${{ steps.upload.outputs.artifact-id }}",
      );
      assert.equal(publish.needs, "prepare");
      assert.equal(publish.uses, "./.github/workflows/publish-package.yml");
      assert.equal(publish.strategy["fail-fast"], false);
      assert.equal(
        publish.strategy.matrix.pkg,
        "${{ fromJSON(needs.prepare.outputs.packages) }}",
      );
      assert.deepEqual(publish.with, {
        package: "${{ matrix.pkg.name }}",
        version: "${{ matrix.pkg.version }}",
        artifact: "${{ needs.prepare.outputs.artifact }}",
      });
      assert.deepEqual(deploy.needs, ["regression", "prepare", "publish"]);
      assert.equal(deploy.uses, "./.github/workflows/site-release.yml");
      assert.equal(deploy.if, undefined);
      assert.deepEqual(deploy.with, {
        artifact: "${{ needs.regression.outputs.site }}",
        packages: "${{ needs.prepare.outputs.packages }}",
      });
      assert.deepEqual(summary.needs, [
        "check",
        "regression",
        "prepare",
        "publish",
        "deploy",
      ]);
      assert.match(summary.if, /!cancelled\(\)/);
      assert.equal(summary.steps.at(-1).env.RESULTS, "${{ toJSON(needs) }}");
      for (const job of Object.values(workflow.jobs)) {
        assert.equal(
          job.permissions?.["id-token"] === "write",
          job === publish,
        );
        assert.equal(job.permissions?.contents === "write", job === publish);
      }
    } else if (name === "site-release.yml") {
      assert.equal(workflow.name, "Deploy · Website");
      assert.deepEqual(workflow.on.workflow_run, {
        workflows: ["CI · Quick Checks"],
        types: ["completed"],
      });
      assert.deepEqual(Object.keys(workflow.on.workflow_call.inputs), [
        "artifact",
        "packages",
      ]);
      assert.equal(
        workflow.on.workflow_call.outputs.url.value,
        "${{ jobs.deploy.outputs.url }}",
      );
      assert.equal(workflow.on.workflow_dispatch.inputs.run_id.required, true);
      const { select, deploy } = workflow.jobs;
      assert.equal(
        select.steps.at(-1).env.RELEASE_ARTIFACT,
        "${{ inputs.artifact }}",
      );
      assert.equal(deploy.outputs.url, "${{ steps.deploy.outputs.url }}");
      assert.match(
        workflow.env.RUN_ID,
        /github\.event\.workflow_run\.id \|\| inputs\.run_id \|\| github\.run_id/,
      );
      assert.match(select.if, /github\.ref == 'refs\/heads\/main'/);
      assert.match(select.if, /workflow_run\.conclusion == 'success'/);
      assert.equal(deploy.needs, "select");
      assert.equal(deploy.steps[0].with.ref, undefined);
      const download = deploy.steps.find(
        (step) => step.uses === "actions/download-artifact@v8",
      );
      assert.match(
        download.with["artifact-ids"],
        /needs\.select\.outputs\.artifact/,
      );
      assert.equal(download.with.path, "apps/site/dist");
      const verify = deploy.steps.find((step) =>
        step.run?.includes("verify-site.sh"),
      );
      assert.equal(verify.if, "steps.deploy.outputs.url");
      assert.equal(verify.env.SITE_VERIFY_TIMEOUT, "300");
      assert.match(verify.run, /production.*intloom\.ai/);
      assert.ok(
        Number(verify.env.SITE_VERIFY_TIMEOUT) < deploy["timeout-minutes"] * 60,
      );
      assert.match(
        deploy.steps.find((step) => step.id === "deploy").if,
        /steps\.current\.outputs\.current == 'true'/,
      );
    } else if (name === "publish-package.yml") {
      assert.equal(workflow.name, "Shared · Publish npm Package");
      assert.deepEqual(Object.keys(workflow.on), ["workflow_call"]);
      assert.deepEqual(Object.keys(workflow.on.workflow_call.inputs), [
        "package",
        "version",
        "artifact",
      ]);
      assert.ok(workflow.jobs.dependencies["timeout-minutes"] > 70);
      assert.equal(workflow.jobs.publish.environment, "npm");
      for (const [job, { permissions }] of Object.entries(workflow.jobs)) {
        assert.equal(permissions?.["id-token"] === "write", job === "publish");
        assert.equal(permissions?.contents === "write", job === "record");
      }
      assert.equal(workflow.jobs.publish.needs, "dependencies");
      assert.match(
        workflow.jobs.publish.steps.at(-2).run,
        /git\/ref\/heads\/main/,
      );
      assert.match(
        workflow.jobs.publish.steps.at(-2).env.ENABLED,
        /NPM_PUBLISH_ENABLED/,
      );
      const candidate = action("download-npm-candidate").find(
        (step) => step.uses === "actions/download-artifact@v8",
      );
      assert.equal(candidate.with["artifact-ids"], "${{ inputs.artifact }}");
      assert.equal(candidate.with["run-id"], undefined);
      assert.equal(workflow.jobs.verify.needs, "publish");
      assert.equal(workflow.jobs.record.needs, "verify");
      assert.match(
        workflow.jobs.record.steps.at(-1).run,
        /publish-github-release\.mjs npm /,
      );
    }
  }
});

test("release checks Cloudflare configuration and passes credentials only to website deployment", async () => {
  const { check, regression, publish, deploy } =
    readWorkflow("release.yml").jobs;
  const site = readWorkflow("site-release.yml");
  const credentials = {
    CLOUDFLARE_API_TOKEN: "${{ secrets.CLOUDFLARE_API_TOKEN }}",
    CLOUDFLARE_ACCOUNT_ID: "${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
  };
  assert.deepEqual(deploy.secrets, credentials);
  assert.equal(regression.secrets, undefined);
  assert.equal(publish.secrets, undefined);
  assert.deepEqual(site.on.workflow_call.secrets, {
    CLOUDFLARE_API_TOKEN: { required: true },
    CLOUDFLARE_ACCOUNT_ID: { required: true },
  });

  const preflight = check.steps.find((step) => step.env?.HAS_API_TOKEN);
  assert.deepEqual(preflight.env, {
    HAS_API_TOKEN: "${{ secrets.CLOUDFLARE_API_TOKEN != '' }}",
    HAS_ACCOUNT_ID: "${{ secrets.CLOUDFLARE_ACCOUNT_ID != '' }}",
  });
  const run = (step, env) =>
    promisify(execFile)("bash", ["-e", "-c", step.run], { env });
  const configured = { HAS_API_TOKEN: "true", HAS_ACCOUNT_ID: "true" };
  await run(preflight, configured);
  const upload = site.jobs.deploy.steps.find((step) => step.id === "deploy");
  for (const [name, expression] of Object.entries(credentials)) {
    assert.equal(upload.env[name], expression);
    const flag = name.replace("CLOUDFLARE_", "HAS_");
    const missing = new RegExp(`Missing repository secret ${name}`);
    await assert.rejects(run(preflight, { ...configured, [flag]: "false" }), {
      stdout: missing,
    });
    await assert.rejects(run(upload, { ...credentials, [name]: "" }), {
      stderr: new RegExp(`Missing ${name}`),
    });
  }
});

test("only a manual release.yml run on the repository's main branch can publish", () => {
  const env = {
    GITHUB_REPOSITORY: "ole3021/intloom",
    GITHUB_REF: "refs/heads/main",
    GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_WORKFLOW_REF:
      "ole3021/intloom/.github/workflows/release.yml@refs/heads/main",
  };
  requireReleaseWorkflow(env);
  for (const [key, value] of Object.entries({
    GITHUB_REPOSITORY: "fork/intloom",
    GITHUB_REF: "refs/heads/feature",
    GITHUB_EVENT_NAME: "push",
    GITHUB_WORKFLOW_REF: env.GITHUB_WORKFLOW_REF.replace(
      "release.yml",
      "full.yml",
    ),
  }))
    assert.throws(() => requireReleaseWorkflow({ ...env, [key]: value }), key);
});

test("release waits for matching quick checks on the merged main revision", async (t) => {
  const repo = "owner/project";
  const sha = "a".repeat(40);
  const other = "b".repeat(40);
  const run = {
    path: ".github/workflows/verify.yml",
    event: "push",
    status: "completed",
    conclusion: "success",
    head_sha: sha,
    head_branch: "main",
    head_repository: { full_name: repo },
    html_url: "https://example.com/runs/1",
  };
  const pull = {
    merge_commit_sha: sha,
    merged_at: "2026-01-01",
    base: { ref: "main", repo: { full_name: repo } },
  };
  const head = { sha };
  const runs = [];
  const responses = {
    [`commits/${sha}/pulls`]: [pull],
    "git/ref/heads/main": { object: head },
    [`actions/workflows/verify.yml/runs?event=push&branch=main&head_sha=${sha}`]:
      { workflow_runs: runs },
  };
  const wait = () => waitForQuickChecks(repo, sha, (path) => responses[path]);
  let elapsed = 0;
  t.mock.method(Date, "now", () => elapsed);
  t.mock.method(console, "log", () => {});
  const delay = t.mock.method(timers, "setTimeout", async (ms) => {
    elapsed += ms;
    if (runs.length === 0)
      runs.push({ ...run, status: "in_progress", conclusion: null });
    else runs[0] = run;
  });
  await wait();
  assert.equal(delay.mock.callCount(), 2);
  delay.mock.mockImplementation(async () => {
    elapsed += 20 * 60_000;
  });
  for (const [key, value] of Object.entries({
    head_repository: { full_name: "fork/project" },
    event: "workflow_dispatch",
    path: ".github/workflows/full.yml",
    head_branch: "feature",
    head_sha: other,
  })) {
    runs[0] = { ...run, [key]: value };
    await assert.rejects(wait(), /Timed out/, key);
  }
  for (const conclusion of ["cancelled", "failure", "skipped"]) {
    runs[0] = { ...run, conclusion };
    await assert.rejects(wait(), /Quick checks/);
  }
  runs[0] = run;
  head.sha = other;
  await assert.rejects(wait(), /advanced/);
  head.sha = sha;
  pull.merge_commit_sha = other;
  await assert.rejects(wait(), /merged PR/);
});

test("only a successful empty plan can skip the entire release and still succeed", () => {
  const jobs = {
    check: { result: "success", outputs: { has_packages: "false" } },
    regression: { result: "skipped" },
    prepare: { result: "skipped", outputs: {} },
    publish: { result: "skipped" },
    deploy: { result: "skipped", outputs: {} },
  };
  const summary = () =>
    releaseSummary({ sha: "a".repeat(40), platform: "Linux", jobs }, new Map());
  const { complete, markdown } = summary();
  assert.equal(complete, true);
  assert.match(markdown, /No npm packages to publish/);
  assert.match(markdown, /Full regression \(Linux\): skipped/);
  assert.match(markdown, /npm publication and installation: skipped/);
  assert.match(markdown, /Website: skipped/);
  assert.doesNotMatch(markdown, /Release incomplete|Recover a failed release/);

  jobs.regression.result = "failure";
  assert.equal(summary().complete, false);
  jobs.regression.result = "skipped";
  jobs.check.result = "failure";
  assert.equal(summary().complete, false);
  jobs.check.result = "success";
  jobs.check.outputs = {};
  assert.equal(summary().complete, false);
  jobs.check.outputs.has_packages = "true";
  assert.equal(summary().complete, false);
});

test("release deployment and summary require all planned GitHub Releases at the tested commit", () => {
  const sha = "a".repeat(40);
  const packages = [
    { name: "@intloom/cli", version: "1.0.1" },
    { name: "intloom", version: "1.0.1" },
  ];
  const releases = new Map([["@intloom/cli@1.0.1", sha]]);
  const artifact = "214";
  const head = { sha };
  const deploy = () =>
    releaseSiteTarget(
      { sha, artifact, packages },
      () => ({ object: head }),
      releases,
    );
  const jobs = {
    check: { result: "success", outputs: { has_packages: "true" } },
    regression: { result: "success" },
    prepare: {
      result: "success",
      outputs: { packages: JSON.stringify(packages) },
    },
    publish: { result: "success" },
    deploy: { result: "success", outputs: { url: "https://intloom.ai" } },
  };
  const summary = () =>
    releaseSummary({ sha, platform: "Linux", jobs }, releases);
  assert.throws(deploy, /Missing release/);
  assert.equal(summary().complete, false);
  assert.match(summary().markdown, /intloom@1.0.1 · GitHub Release incomplete/);
  assert.doesNotMatch(summary().markdown, /temporary website failure/);
  releases.set("intloom@1.0.1", "b".repeat(40));
  assert.throws(deploy, /Missing release/);
  releases.set("intloom@1.0.1", sha);
  assert.deepEqual(deploy(), { channel: "production", sha, artifact });
  assert.equal(summary().complete, true);
  assert.match(summary().markdown, /Release completed/);
  assert.doesNotMatch(summary().markdown, /Recover a failed release/);
  head.sha = "c".repeat(40);
  assert.throws(deploy, /advanced/);
  jobs.deploy.result = "failure";
  const failedWebsite = summary();
  assert.equal(failedWebsite.complete, false);
  assert.match(failedWebsite.markdown, /Website: failure/);
  assert.match(failedWebsite.markdown, /Do not republish/);
  assert.match(failedWebsite.markdown, /Quick Checks/);
  assert.match(failedWebsite.markdown, /Recover a failed release/);
  jobs.deploy.result = "success";
  jobs.deploy.outputs = {};
  assert.equal(summary().complete, false);
  jobs.deploy.result = "skipped";
  jobs.publish.result = "failure";
  assert.match(summary().markdown, /Release incomplete/);
  assert.match(summary().markdown, /Check which versions reached npm/);
  assert.doesNotMatch(summary().markdown, /Do not republish/);
  jobs.prepare.outputs = {};
  assert.equal(summary().complete, false);
});

test("site verification requires consecutive byte matches across both hosts after propagation", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "site-verify-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const dist = join(cwd, "apps/site/dist");
  const routes = new Map();
  for (const locale of ["en", "zh"]) {
    const prefix = locale === "en" ? "" : "zh/";
    for (const file of [
      "index.html",
      "docs/index.html",
      "looms.html",
      "cases.html",
      "cases/first-case.html",
      "docs/guide/quick-start.html",
    ]) {
      routes.set(
        `/${prefix}${file.replace(/(index)?\.html$/, "")}`,
        prefix + file,
      );
    }
    const index = `static/search_index.${locale}.abc.json`;
    routes.set(`/${index}`, index);
  }
  for (const file of [
    "static/css/styles.abc.css",
    "static/js/index.abc.js",
    "SKILL.md",
    "skills/loom-develop/references/status.md",
    "skills/loom-develop.tar.gz",
    ".well-known/agent-skills/index.json",
  ])
    routes.set(`/${file}`, file);
  for (const file of routes.values()) {
    mkdirSync(dirname(join(dist, file)), { recursive: true });
    writeFileSync(join(dist, file), file);
  }

  let passes = 0;
  let permanent = false;
  const server = createServer((req, res) => {
    const route = req.url.replace(/^\/(primary|public)/, "");
    const file = routes.get(route);
    res.setHeader("cf-ray", "example-LHR");
    if (!file) res.writeHead(404);
    if (req.url === "/primary/") passes++;
    if (req.url === "/public/zh/" && (permanent || passes === 2)) {
      res.end("old page");
    } else if (passes === 3 && route === "/") {
      res.writeHead(503).end();
    } else if (passes === 4 && route === "/static/js/index.abc.js") {
      res.writeHead(404).end();
    } else {
      res.end(file);
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  const script = fileURLToPath(
    new URL("../../.github/scripts/verify-site.sh", import.meta.url),
  );
  // Advance the verifier's clock without delaying the test between real HTTP requests.
  const verify = () =>
    promisify(execFile)(
      "bash",
      [
        "-c",
        'sleep() { SECONDS=$((SECONDS+$1)); }; SITE_VERIFY_TIMEOUT=60; source "$@"',
        "verify",
        script,
        `${origin}/primary/`,
        `${origin}/public`,
      ],
      { cwd, timeout: 15000 },
    );
  const { stdout, stderr } = await verify();
  assert.equal(passes, 6);
  assert.match(
    stdout,
    /20 files on each of 2 targets \(consecutive passes: 2\)/,
  );
  assert.match(stderr, /public\/zh\/ .*cf-ray=example-LHR/);
  assert.match(stderr, /HTTP 503/);
  assert.match(stderr, /index\.abc\.js .*HTTP 404/);
  permanent = true;
  await assert.rejects(verify(), (error) => {
    assert.equal(error.code, 1);
    assert.match(error.stderr, /did not match.*within 60s/);
    return true;
  });
  const attempts = passes;
  rmSync(join(dist, "static/search_index.en.abc.json"));
  await assert.rejects(verify(), {
    code: 1,
    stderr: /Missing or empty site artifact/,
  });
  assert.equal(passes, attempts);
});

test("site deployment accepts a current main merge or an open same-repository PR", () => {
  const repo = "owner/project";
  const sha = "a".repeat(40);
  const run = {
    path: ".github/workflows/verify.yml",
    head_repository: { full_name: repo },
    conclusion: "success",
    event: "push",
    head_branch: "main",
    head_sha: sha,
  };
  const pull = {
    number: 8,
    state: "closed",
    base: { ref: "main", repo: { full_name: repo } },
    head: { sha, repo: { full_name: repo } },
    merged_at: "2026-01-01T00:00:00Z",
    merge_commit_sha: sha,
  };
  const site = { name: "site-dist", id: 12, expired: false };
  const artifacts = [site];
  const main = { object: { sha } };
  const responses = {
    "actions/runs/1": run,
    "actions/runs/1/artifacts": { artifacts },
    "git/ref/heads/main": main,
    [`commits/${sha}/pulls`]: [pull],
    "pulls/8": pull,
  };
  const available = [...packageSources().values()].map(
    ({ name, version }) => `${name}@${version}`,
  );
  const published = new Set(available);
  const select = (manual = false) =>
    siteTarget(
      { repo, runId: "1", manual },
      (path) => responses[path],
      () => published,
    );

  assert.deepEqual(select(), {
    channel: "production",
    sha,
    artifact: site.id,
  });
  published.delete(available[0]);
  assert.ok(select().deferred.includes(available[0]));
  assert.throws(() => select(true), /Website held/);
  run.path = ".github/workflows/full.yml";
  assert.throws(() => select());
  run.path = ".github/workflows/release.yml";
  run.event = "workflow_dispatch";
  assert.throws(() => select(true));
  run.path = ".github/workflows/verify.yml";
  assert.ok(select().deferred);
  run.event = "push";
  main.object.sha = "b".repeat(40);
  assert.equal(select(), undefined);
  assert.throws(() => select(true), /no longer matches/);
  main.object.sha = sha;
  pull.merged_at = null;
  assert.throws(() => select(), /merged PR/);

  run.event = "pull_request";
  run.pull_requests = [{ number: 8, base: pull.base, head: { sha } }];
  assert.equal(select(), undefined);
  pull.state = "open";
  assert.deepEqual(select(), { channel: "preview", pr: 8, sha, artifact: 12 });
  assert.throws(() => select(true));
  pull.head.repo.full_name = "fork/project";
  assert.equal(select(), undefined);
  pull.head.repo.full_name = repo;
  pull.head.sha = "c".repeat(40);
  assert.equal(select(), undefined);
  site.expired = true;
  assert.throws(() => select(), /Expired/);
  artifacts.shift();
  assert.equal(select(), undefined);
  run.conclusion = "failure";
  assert.throws(() => select());
});

const product = ["verify"];

test("repository and release checks run without product builds or npm candidates", () => {
  for (const file of [
    ".gitignore",
    "AGENTS.md",
    "LICENSE",
    "README.md",
    "apps/studio/README.md",
    "examples/README.md",
    "releases/README.md",
    ".github/dependabot.yml",
    ".github/ISSUE_TEMPLATE/bug.yml",
    ".github/pull_request_template.md",
    ".github/workflows/full.yml",
    ".github/workflows/publish-package.yml",
    ".github/workflows/release.yml",
    ".github/actions/download-npm-candidate/action.yml",
    ".github/actions/test-libraries/action.yml",
    ".github/scripts/publish-npm.mjs",
    ".github/scripts/publish-github-release.mjs",
    ".github/scripts/release.mjs",
    ".github/scripts/release-summary.mjs",
    "test/engineering/authoring-docs.test.mjs",
    "test/engineering/npm-release.test.mjs",
  ]) {
    assert.deepEqual(checksFor([file]), ["automation"], file);
  }
  for (const file of [
    ".github/actions/verify-site/action.yml",
    ".github/scripts/site-target.mjs",
    ".github/scripts/verify-site.sh",
    ".github/scripts/github-releases.mjs",
    ".github/workflows/site-release.yml",
  ]) {
    assert.deepEqual(checksFor([file]), ["automation", "site"], file);
  }
});

test("mixed changes retain website and product coverage without duplicating the engineering suite", () => {
  for (const [files, expected] of [
    [[], []],
    [["docs/README.md", "apps/site/i18n/zh/page.md"], ["site"]],
    [["skills/loom-develop/SKILL.md"], ["site"]],
    [["skills/loom-develop/references/workflow.md"], ["site"]],
    [
      ["README.md", "docs/README.md"],
      ["automation", "site"],
    ],
    [["packages/kernel/src/index.ts", "AGENTS.md"], product],
    [["apps/cli/src/bin.ts"], product],
    [["apps/cli/LICENSE"], product],
    [["scripts/prepare-release-candidate.mjs"], product],
    [["unknown"], product],
    [[".github/scripts/unknown.mjs"], [...product, "site"]],
    [[".github/workflows/verify.yml"], [...product, "site"]],
    [["bun.lock"], [...product, "site"]],
    [["examples/hello-loom/README.md"], [...product, "site"]],
    [["packages/kernel/package.json"], [...product, "site"]],
    [
      [".github/workflows/site-release.yml", "apps/cli/src/bin.ts"],
      [...product, "site"],
    ],
  ]) {
    assert.deepEqual(checksFor(files), expected, files.join(", "));
    assert.deepEqual(checksFor(files.toReversed()), expected);
  }
});

test("a failed, skipped, cancelled or missing required job blocks the merge", () => {
  for (const [files, required] of [
    [[], []],
    [["AGENTS.md"], ["automation"]],
    [[".github/workflows/site-release.yml"], ["automation", "site"]],
    [["apps/site/package.json"], ["site"]],
    [["scripts/build.mjs"], product],
    [["bun.lock"], [...product, "site"]],
  ]) {
    const jobs = Object.fromEntries(
      required.map((job) => [job, { result: "success" }]),
    );
    jobs.scope = {
      result: "success",
      outputs: { jobs: JSON.stringify(checksFor(files)) },
    };
    assert.deepEqual(failedChecks(jobs), [], `${files}`);
    for (const job of ["scope", ...required]) {
      for (const result of ["skipped", "failure", "cancelled", undefined]) {
        const changed = { ...jobs, [job]: result && { ...jobs[job], result } };
        assert.ok(
          failedChecks(changed).includes(job),
          `${files}: ${job} ${result}`,
        );
      }
    }
  }
});
