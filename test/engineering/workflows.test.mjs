import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parseDocument } from "yaml";
import { checksFor, failedChecks } from "../../.github/scripts/ci-scope.mjs";
import {
  assertMatchingCandidate,
  assertPrPlan,
  findPrCandidate,
} from "../../.github/scripts/pr-npm-candidate.mjs";
import { siteTarget } from "../../.github/scripts/site-target.mjs";

test("CI gates npm publishing and website deployment and keeps Studio paused", () => {
  // biome-ignore lint/suspicious/noTemplateCurlyInString: GitHub Actions expressions are literal YAML values.
  const paused = "${{ false }}";
  const directory = new URL("../../.github/workflows/", import.meta.url);
  const groups = {
    "release.yml": "libraries",
    "cli-release.yml": "cli",
    "loom-release.yml": "looms",
  };
  const names = readdirSync(directory);
  for (const file of Object.keys(groups)) assert.ok(names.includes(file));
  for (const name of names) {
    const document = parseDocument(
      readFileSync(new URL(name, directory), "utf8"),
    );
    assert.deepEqual(document.errors, [], name);
    const workflow = document.toJS();
    for (const job of Object.values(workflow.jobs)) {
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
      assert.equal(workflow.name, "CI · Verify");
      assert.deepEqual(workflow.on.push.branches, ["**"]);
      assert.deepEqual(workflow.on.pull_request.branches, ["main"]);
      assert.deepEqual(workflow.permissions, { contents: "read" });
      const main = workflow.jobs["main-candidate"];
      assert.match(main.if, /github\.event_name == 'push'.*refs\/heads\/main/);
      assert.deepEqual(main.permissions, {
        contents: "read",
        actions: "read",
        "pull-requests": "read",
      });
      const upload = main.steps.find(
        (step) => step.with?.name === "npm-candidate",
      );
      assert.equal(upload.if, "steps.compare.outcome == 'success'");
      assert.ok(main.steps.some((step) => step.run?.includes("--pack-only")));
      assert.match(
        workflow.jobs.verify.if,
        /needs\.main-candidate\.outputs\.verified != 'true'/,
      );
      const { verify, "verify-macos": mac, rehearse, branch } = workflow.jobs;
      assert.equal(verify["runs-on"], "ubuntu-24.04");
      assert.equal(mac["runs-on"], "macos-15");
      assert.equal(mac.if, verify.if);
      assert.deepEqual(mac.steps, verify.steps);
      assert.ok(
        verify.steps.some((step) => step.run?.includes("--defer-consumers")),
      );
      assert.deepEqual(rehearse.needs, ["verify", "verify-macos"]);
      for (const id of ["npm-consumers", "library-consumers"]) {
        const job = workflow.jobs[id];
        assert.equal(job.needs, "verify");
        assert.deepEqual(job.strategy.matrix.os, ["ubuntu-24.04", "macos-15"]);
        assert.ok(
          job.env?.INTLOOM_REQUIRE_ARCHIVES === "1" ||
            job.steps.some(
              (step) => step.env?.INTLOOM_REQUIRE_ARCHIVES === "1",
            ),
        );
      }
      assert.deepEqual(workflow.jobs["npm-consumers"].strategy.matrix.node, [
        "26.4.0",
        "26.13.0",
      ]);
      assert.ok(
        workflow.jobs.site.steps.some(
          (step) => step.run === "bun run verify:site",
        ),
      );
      assert.ok(branch.steps.some((step) => step.run === "bun run check"));
      assert.match(
        workflow.concurrency["cancel-in-progress"],
        /github.ref != 'refs\/heads\/main'/,
      );
      const site = workflow.jobs.site.steps.at(-1);
      assert.equal(site.uses, "actions/upload-artifact@v7");
      assert.equal(site.with.name, "site-dist");
      assert.equal(site.with.path, "apps/site/dist");
      assert.equal(site.with["if-no-files-found"], "error");
      assert.match(
        workflow.jobs.checks.name,
        /'Branch checks' \|\| 'Merge checks'/,
      );
      assert.equal(workflow.jobs.checks.if, "always()");
      assert.equal(
        workflow.jobs.checks.steps.at(-1).run,
        "node .github/scripts/ci-scope.mjs --check",
      );
      for (const job of Object.values(workflow.jobs))
        assert.ok(job["timeout-minutes"] > 0, job.name);
      const diagnostics = workflow.jobs.site.steps.find(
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
      for (const job of [
        "verify",
        "npm-consumers",
        "library-consumers",
        "rehearse",
      ]) {
        assert.ok(
          workflow.jobs[job].steps.some(
            (step) => step.with?.name === "npm-candidate",
          ),
          job,
        );
      }
    } else if (name === "site-release.yml") {
      assert.deepEqual(workflow.on.workflow_run, {
        workflows: ["CI · Verify"],
        types: ["completed"],
      });
      assert.equal(workflow.on.workflow_dispatch.inputs.run_id.required, true);
      const { select, deploy } = workflow.jobs;
      assert.ok(select["timeout-minutes"] > 60);
      assert.ok(
        select.steps.some(
          (step) =>
            step.run?.includes("wait-for-releases.mjs") &&
            step.if === "steps.target.outputs.npm",
        ),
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
      assert.match(
        deploy.steps.find((step) => step.id === "deploy").if,
        /steps\.current\.outputs\.current == 'true'/,
      );
    } else if (name === "publish-package.yml") {
      assert.deepEqual(Object.keys(workflow.on), ["workflow_call"]);
      assert.ok(workflow.jobs.dependencies["timeout-minutes"] > 70);
      assert.equal(workflow.jobs.publish.environment, "npm");
      for (const [job, { permissions }] of Object.entries(workflow.jobs)) {
        assert.equal(permissions?.["id-token"] === "write", job === "publish");
        assert.equal(permissions?.contents === "write", job === "record");
      }
      assert.equal(workflow.jobs.publish.needs, "dependencies");
      assert.equal(workflow.jobs.verify.needs, "publish");
      assert.equal(workflow.jobs.record.needs, "verify");
    } else if (groups[name]) {
      const { select, publish } = workflow.jobs;
      assert.deepEqual(workflow.on.workflow_run.workflows, ["CI · Verify"]);
      assert.deepEqual(workflow.on.workflow_run.branches, ["main"]);
      assert.match(select.if, /NPM_PUBLISH_ENABLED == 'true'/);
      assert.match(select.if, /github\.ref == 'refs\/heads\/main'/);
      assert.equal(
        select.steps.find((step) => step.id === "plan").with.group,
        groups[name],
      );
      assert.equal(publish.with.group, groups[name]);
      assert.equal(publish.uses, "./.github/workflows/publish-package.yml");
      if (name === "cli-release.yml") {
        const { launcher } = workflow.jobs;
        assert.equal(publish.with.package, "@intloom/cli");
        assert.equal(launcher.with.package, "intloom");
        assert.equal(launcher.uses, publish.uses);
        assert.deepEqual(launcher.needs, ["select", "publish"]);
        assert.match(launcher.if, /needs\.publish\.result == 'success'/);
        assert.match(
          launcher.if,
          /needs\.select\.outputs\.cli == '' && needs\.publish\.result == 'skipped'/,
        );
        assert.match(launcher.if, /needs\.select\.outputs\.launcher != ''/);
        assert.equal(launcher.with.artifact, publish.with.artifact);
      } else assert.equal(publish.strategy["fail-fast"], false);
      assert.equal(workflow.on.workflow_dispatch.inputs.package.required, true);
    } else {
      assert.equal(workflow.on, "workflow_dispatch", name);
      assert.equal(workflow.jobs.select.if, paused, name);
      if (name === "app-release.yml") {
        assert.equal(workflow.jobs.installers.if, paused, name);
      }
    }
  }
});

test("main can reuse only a successful verification of the merged PR head", () => {
  const repo = "owner/project";
  const sha = "a".repeat(40);
  const head = "b".repeat(40);
  const run = {
    id: 32,
    path: ".github/workflows/verify.yml",
    event: "pull_request",
    conclusion: "success",
    head_sha: head,
    head_repository: { full_name: repo },
    pull_requests: [],
  };
  const artifact = { id: 45, name: "npm-candidate", expired: false };
  const responses = {
    [`commits/${sha}/pulls`]: [
      {
        merged_at: "2026-01-01T00:00:00Z",
        merge_commit_sha: sha,
        base: { ref: "main", repo: { full_name: repo } },
        head: { sha: head, repo: { full_name: repo } },
      },
    ],
    [`actions/workflows/verify.yml/runs?event=pull_request&status=success&head_sha=${head}`]:
      {
        workflow_runs: [run],
      },
    "actions/runs/32/artifacts?name=npm-candidate": {
      total_count: 1,
      artifacts: [artifact],
    },
  };
  const find = () => findPrCandidate({ repo, sha }, (path) => responses[path]);
  assert.deepEqual(find(), { run: run.id, artifact: artifact.id, head });
  run.conclusion = "failure";
  assert.equal(find(), undefined);
  run.conclusion = "success";
  artifact.expired = true;
  assert.equal(find(), undefined);
});

test("the main release plan and rebuilt bytes must match the test merge", () => {
  const sha = "a".repeat(40);
  const base = "b".repeat(40);
  const head = "c".repeat(40);
  const commit = "d".repeat(40);
  const tree = "e".repeat(40);
  const item = { name: "intloom", publish: true, sha256: "pr-digest" };
  const reviewed = { commit, base, packages: [item] };
  const plan = { base, head, tree, selected: [item.name] };
  const tested = {
    tree: { sha: tree },
    parents: [{ sha: base }, { sha: head }],
  };
  const api = (path) => {
    assert.equal(path, `git/commits/${commit}`);
    return tested;
  };

  assertPrPlan(reviewed, plan, api);
  assertPrPlan(
    { ...reviewed, packages: [{ ...item, publish: false }] },
    { ...plan, selected: [] },
    api,
  );
  assert.throws(
    () => assertPrPlan(reviewed, { ...plan, selected: [] }, api),
    /release plan changed/,
  );
  assert.throws(
    () => assertPrPlan(reviewed, { ...plan, tree: "f".repeat(40) }, api),
    /different source tree/,
  );
  assert.throws(
    () => assertPrPlan(reviewed, { ...plan, base: sha }, api),
    /different main base/,
  );
  assert.throws(() => assertPrPlan(reviewed, { ...plan, head: sha }, api));

  const candidate = { ...reviewed, commit: sha };
  assertMatchingCandidate(candidate, reviewed, sha);
  assert.throws(
    () => assertMatchingCandidate(reviewed, reviewed, sha),
    /not built from main/,
  );
  assert.throws(
    () =>
      assertMatchingCandidate(
        { ...candidate, packages: [{ ...item, sha256: "different" }] },
        reviewed,
        sha,
      ),
    /differ from the tested PR/,
  );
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
  const select = (manual = false) =>
    siteTarget({ repo, runId: "1", manual }, (path) => responses[path]);

  assert.deepEqual(select(), {
    channel: "production",
    sha,
    artifact: site.id,
    npm: undefined,
  });
  artifacts.push({ name: "npm-candidate", id: 13, expired: false });
  assert.equal(select(true).npm, 13);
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

test("check scope isolates website changes and runs regression on product and shared changes", () => {
  assert.deepEqual(checksFor([], false), []);
  assert.deepEqual(checksFor(["apps/cli/src/bin.ts"], true), ["branch"]);
  assert.deepEqual(
    checksFor(["docs/README.md", "apps/site/i18n/zh/page.md"], false),
    ["site"],
  );
  const product = [
    "verify",
    "verify-macos",
    "library-consumers",
    "npm-consumers",
    "rehearse",
  ];
  assert.deepEqual(checksFor(["packages/kernel/src/index.ts"], false), product);
  assert.deepEqual(checksFor(["unknown"], false), product);
  assert.deepEqual(checksFor(["bun.lock"], false), [...product, "site"]);
  assert.deepEqual(checksFor(["examples/hello-loom/README.md"], false), [
    ...product,
    "site",
  ]);
});

test("a failed, skipped, cancelled or missing required job blocks the merge", () => {
  const product = [
    "verify",
    "verify-macos",
    "library-consumers",
    "npm-consumers",
    "rehearse",
  ];
  for (const [files, mode, required] of [
    [[], "pr", []],
    [["docs/README.md"], "branch", ["branch"]],
    [["apps/site/package.json"], "main", ["site"]],
    [["scripts/build.mjs"], "pr", product],
    [["bun.lock"], "pr", [...product, "site"]],
    [["bun.lock"], "main", ["main-candidate", ...product, "site"]],
    [["bun.lock"], "reuse", ["main-candidate", "site"]],
    [["scripts/build.mjs"], "reuse", ["main-candidate"]],
  ]) {
    const main = mode === "main" || mode === "reuse";
    const jobs = Object.fromEntries(
      required.map((job) => [job, { result: "success" }]),
    );
    jobs.scope = {
      result: "success",
      outputs: { jobs: JSON.stringify(checksFor(files, mode === "branch")) },
    };
    if (mode === "reuse") jobs["main-candidate"].outputs = { verified: "true" };
    assert.deepEqual(failedChecks(jobs, main), [], `${mode} ${files}`);
    for (const job of ["scope", ...required]) {
      for (const result of ["skipped", "failure", "cancelled", undefined]) {
        const changed = { ...jobs, [job]: result && { ...jobs[job], result } };
        assert.ok(
          failedChecks(changed, main).includes(job),
          `${mode} ${files}: ${job} ${result}`,
        );
      }
    }
  }
});
