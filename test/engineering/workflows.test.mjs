import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parseDocument } from "yaml";
import { checksFor } from "../../.github/scripts/ci-scope.mjs";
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
      assert.equal(publish.strategy["fail-fast"], false);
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

test("check scope isolates Docs and experiments and runs regression on product and shared changes", () => {
  assert.deepEqual(checksFor(["experiments/data.json"], false), []);
  assert.deepEqual(checksFor(["apps/cli/src/bin.ts"], true), ["branch"]);
  assert.deepEqual(
    checksFor(["docs/README.md", "apps/site/i18n/zh/page.md"], false),
    ["site"],
  );
  const product = ["verify", "library-consumers", "npm-consumers", "rehearse"];
  assert.deepEqual(checksFor(["packages/kernel/src/index.ts"], false), product);
  assert.deepEqual(checksFor(["unknown"], false), product);
  assert.deepEqual(checksFor(["bun.lock"], false), [...product, "site"]);
  assert.deepEqual(checksFor(["examples/hello-loom/README.md"], false), [
    ...product,
    "site",
  ]);
});
