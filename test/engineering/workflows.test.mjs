import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parseDocument } from "yaml";
import { checksFor } from "../../.github/scripts/ci-scope.mjs";

test("CI verifies pushes and PRs, gates npm publishing, and keeps Studio and website deployment paused", () => {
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
