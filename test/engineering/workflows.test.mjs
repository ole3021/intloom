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
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { parseDocument } from "yaml";
import { checksFor, failedChecks } from "../../.github/scripts/ci-scope.mjs";
import { publisherPaths } from "../../.github/scripts/npm-candidate.mjs";
import {
  assertMatchingCandidate,
  assertPrPlan,
  findPrCandidate,
} from "../../.github/scripts/pr-npm-candidate.mjs";
import { siteTarget } from "../../.github/scripts/site-target.mjs";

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

test("CI gates the three npm publishers and website deployment", () => {
  const directory = new URL("../../.github/workflows/", import.meta.url);
  const groups = {
    "release.yml": "libraries",
    "cli-release.yml": "cli",
    "loom-release.yml": "looms",
  };
  const names = readdirSync(directory).sort();
  assert.deepEqual(
    names,
    [
      ...Object.keys(groups),
      "publish-package.yml",
      "site-release.yml",
      "verify.yml",
    ].sort(),
  );
  for (const name of names) {
    const document = parseDocument(
      readFileSync(new URL(name, directory), "utf8"),
    );
    assert.deepEqual(document.errors, [], name);
    const workflow = document.toJS();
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
      assert.equal(workflow.name, "CI · Verify");
      assert.deepEqual(workflow.on, {
        pull_request: { branches: ["main"] },
        push: { branches: ["main"] },
      });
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
      const {
        verify,
        "verify-macos": mac,
        rehearse,
        automation,
      } = workflow.jobs;
      assert.equal(verify["runs-on"], "ubuntu-24.04");
      assert.equal(mac["runs-on"], "macos-26");
      assert.equal(mac.name, `Verify product · ${mac["runs-on"]}`);
      assert.equal(mac.if, verify.if);
      assert.deepEqual(mac.steps, verify.steps);
      assert.ok(
        verify.steps.some((step) => step.run?.includes("--defer-consumers")),
      );
      assert.deepEqual(rehearse.needs, ["verify", "verify-macos"]);
      for (const id of ["npm-consumers", "library-consumers"]) {
        const job = workflow.jobs[id];
        assert.equal(job.needs, "verify");
        assert.deepEqual(job.strategy.matrix.os, [
          verify["runs-on"],
          mac["runs-on"],
        ]);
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
      assert.equal(workflow.jobs.branch, undefined);
      assert.deepEqual(automation.needs, "scope");
      assert.match(automation.if, /'automation'/);
      assert.equal(automation.steps.at(-1).run, "bun run verify:automation");
      assert.match(
        workflow.concurrency["cancel-in-progress"],
        /github.ref != 'refs\/heads\/main'/,
      );
      const site = workflow.jobs.site.steps.at(-1);
      assert.equal(site.uses, "actions/upload-artifact@v7");
      assert.equal(site.with.name, "site-dist");
      assert.equal(site.with.path, "apps/site/dist");
      assert.equal(site.with["include-hidden-files"], true);
      assert.equal(site.with["if-no-files-found"], "error");
      assert.equal(workflow.jobs.checks.name, "Merge checks");
      assert.equal(workflow.jobs.checks.if, "always()");
      assert.equal(
        workflow.jobs.checks.steps.at(-1).run,
        "node .github/scripts/ci-scope.mjs --check",
      );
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
      const wait = select.steps.find((step) =>
        step.run?.includes("wait-for-releases.mjs"),
      );
      assert.equal(wait.if, "steps.target.outputs.npm");
      assert.match(
        wait.env.NPM_PUBLISH_ENABLED,
        /vars\.NPM_PUBLISH_ENABLED == 'true'/,
      );
      assert.match(
        workflow.env.RUN_ID,
        /github\.event\.workflow_run\.id \|\| inputs\.run_id/,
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
      assert.equal(workflow.name, "Shared · Publish npm package");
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
      assert.match(
        workflow.jobs.record.steps.at(-1).run,
        /publish-github-release\.mjs npm /,
      );
    } else if (groups[name]) {
      const { select, publish } = workflow.jobs;
      assert.equal(publisherPaths[groups[name]], `.github/workflows/${name}`);
      assert.match(
        workflow["run-name"],
        /^Publish \$\{\{ inputs\.package \|\| '.+' \}\} · CI \$\{\{ github\.event\.workflow_run\.id \|\| inputs\.run_id \}\}$/,
      );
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
    /16 files on each of 2 targets \(consecutive passes: 2\)/,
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

const product = [
  "verify",
  "verify-macos",
  "library-consumers",
  "npm-consumers",
  "rehearse",
];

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
    ".github/workflows/publish-package.yml",
    ...Object.values(publisherPaths),
    ".github/actions/select-npm-packages/action.yml",
    ".github/scripts/publish-npm.mjs",
    ".github/scripts/publish-github-release.mjs",
    "test/engineering/authoring-docs.test.mjs",
    "test/engineering/npm-release.test.mjs",
  ]) {
    assert.deepEqual(checksFor([file]), ["automation"], file);
  }
  for (const file of [
    ".github/scripts/site-target.mjs",
    ".github/scripts/verify-site.sh",
    ".github/scripts/wait-for-releases.mjs",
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
  for (const [files, mode, required] of [
    [[], "pr", []],
    [["AGENTS.md"], "pr", ["automation"]],
    [[".github/workflows/site-release.yml"], "main", ["automation", "site"]],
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
      outputs: { jobs: JSON.stringify(checksFor(files)) },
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
