# Reproducing an independent V2 batch

Run commands from experiments/professional-capability-v2 unless stated otherwise. Existing results, including failures, are evidence. New work requires a new batch ID and isolated consumer/project directories.

## Recorded conditions

The completed comparison retains A/B 1.0.0 (18 formal trials) and C 1.0.2 with Opera under cohort `browser-opera-v2` (nine formal trials, IDs 201–203 per group). All 27 formal trials and nine reuse trials completed and passed their fixed external functional checks. All 27 authoritative blind-v2 assessments completed and were assessable. These facts do not make runtime completion, internal acceptance and subjective quality interchangeable; the [final report](../reports/final-report.zh.md) explains their differences.

Two initial C 1.0.0 attempts, Original/Skill ID 01, were stopped and retain `aborted.json`, logs and `artifact-at-abort/`. Their resource use is accounted separately. The pre-review and finalized 1.0.1 candidates remain archived; candidate package builds and transport checks are not professional outcomes.

The suite has 15 completed real transport smokes: nine initial 1.0.0 trials, three C 1.0.1 trials at ID 101 (`browser-host-v1`), and three C 1.0.2 trials at ID 201 (`browser-opera-v2`). All produced the marker. They are separate from software completion and from the second-consumer study's sessions.

## Install independent consumers

Use two fresh npm projects: A/B capabilities from the frozen distribution and C capabilities from the [1.0.2 revision](amendments/browser-host-2026-12-11/package-revision-1.0.2/README.md). Both use the original framework archives. Installation may use package caches/network but invokes no model.

The initial C sources under cases/ and archives under distribution/ remain 1.0.0 evidence. Current C source and archives are in the linked revision directory; always pass Opera explicitly instead of relying on the archived capture's historical Brave default.

~~~sh
ab_consumer="$(mktemp -d /tmp/intloom-v2-ab-reproduction-XXXXXX)"
c_consumer="$(mktemp -d /tmp/intloom-v2-c-reproduction-XXXXXX)"
node --input-type=module - "$PWD" "$ab_consumer" "$c_consumer" <<'JS'
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
const [base, abConsumer, cConsumer] = process.argv.slice(2);
const distribution = path.join(base, 'distribution');
const revision = path.join(base, 'execution/amendments/browser-host-2026-12-11/package-revision-1.0.2');
const baseline = JSON.parse(await readFile(path.join(distribution, 'inventory.json'), 'utf8'));
const currentC = JSON.parse(await readFile(path.join(revision, 'inventory.json'), 'utf8'));
for (const [consumer, archiveRoot, capabilities] of [
  [abConsumer, distribution, baseline.packages.filter(p => p.caseId === 'A' || p.caseId === 'B')],
  [cConsumer, revision, currentC.packages]
]) {
  const dependencies = Object.fromEntries(capabilities.map(p => [p.name, 'file:' + path.join(archiveRoot, p.file)]));
  const overrides = {};
  for (const framework of baseline.framework) {
    const archive = 'file:' + path.join(distribution, framework.file);
    if (framework.name === '@intloom/cli') dependencies[framework.name] = archive;
    else overrides[framework.name] = archive;
  }
  await writeFile(path.join(consumer, 'package.json'), JSON.stringify({
    name: 'professional-v2-independent-reproduction', private: true, type: 'module', dependencies, overrides
  }, null, 2));
  console.log(consumer);
}
JS
npm install --prefix "$ab_consumer" --ignore-scripts --no-audit --no-fund
npm install --prefix "$c_consumer" --ignore-scripts --no-audit --no-fund
~~~

Retain the two paths for `--consumer`; install outside the repository dependency tree. The recorded current C consumer is `/tmp/intloom-v2-c-host-browser-1.0.2-jRXN04`. It is evidence for the existing run, not the path for a new reproduction. The initial consumer location remains in `consumption/consumer-location.json`. Do not replace an active installation.

Install evaluator dependencies separately with its lockfile:

~~~sh
bun install --cwd evaluation --frozen-lockfile
~~~

Formal Skill editions use their complete packaged scripts. Actual Codex Skill loading is a separate check: place the whole Skill under a supported project skill directory and invoke its name as documented. The [second-consumer study](../consumption/second-consumer/README.md) records that distinction.

## Public input and direct invocation

Create an input file with fresh absolute workspace/log paths. Current C input explicitly selects Opera:

~~~json
{
  "caseId": "C",
  "workspace": "/absolute/new-project",
  "logs": "/absolute/new-logs",
  "model": "gpt-6.2-astra",
  "effort": "xhigh",
  "gitCommits": true,
  "browserPath": "/Applications/Opera.app/Contents/MacOS/Opera"
}
~~~

`caseId` is A, B or C; A/B omit `browserPath`. Optional `taskText` adds explicit requirements. Optional `smoke:true` requests only a real-model transport check; formal inputs omit it. Package 1.0.2 keeps 1.0.1's capture bytes, including its historical default, so this cohort always supplies the selected Opera path.

Create workspace/log directories before invocation. Choose one edition for each input; comparing editions requires separate input files with distinct, fresh workspace/log paths. Original and Skill wait for the harness:

~~~sh
node /absolute/new-c-consumer/node_modules/@professional-v2/planner-generator-evaluator-original/bin/run.mjs --input /absolute/input.json
node /absolute/new-c-consumer/node_modules/@professional-v2/planner-generator-evaluator-skill/scripts/run.mjs --input /absolute/input.json
~~~

The public Loom CLI submits then queries a Run:

~~~sh
/absolute/new-c-consumer/node_modules/.bin/intloom run /absolute/new-c-consumer/node_modules/@professional-v2/planner-generator-evaluator-loom --input-file /absolute/input.json --work-dir /absolute/new-project --data-dir /absolute/new-kernel-data --json
/absolute/new-c-consumer/node_modules/.bin/intloom result RUN_ID --data-dir /absolute/new-kernel-data --json
~~~

Replace RUN_ID with the returned ID and repeat the result query while not ready. Runtime completion is not independent acceptance. The separate case A host-integration consumer succeeded through this CLI interface without --env; that evidence does not constitute a C direct-CLI test. The controlled suite uses its experiment Kernel controller and explicitly forwards HOME; this is a recorded host-control difference.

When a direct CLI experiment ends, stop only its isolated service:

~~~sh
/absolute/new-c-consumer/node_modules/.bin/intloom kernel stop --data-dir /absolute/new-kernel-data --force --json
~~~

Force cancels active Runs of that selected instance. Never use an unrelated user's or shared data directory.

## New batch execution

Choose a fresh alphanumeric/hyphen/underscore batch ID. Named batches write trials under results/BATCH/, create separate temporary projects containing the batch ID, and keep aggregates under reports/BATCH/. Initial recorded results retain their unqualified locations. Always pass --batch for new reproduction.

| Runner option | Meaning |
| --- | --- |
| `--batch ID` | Result/workspace namespace; keeps new evidence separate |
| `--cohort LABEL` | Conditions recorded in each trial and schedule; does not create an independent result directory |
| `--id-offset 200` | Repetition 1 becomes ID 201, then 202 and 203; the recorded repetition remains 1, 2 or 3 |
| `--browser-path PATH` | Populates C input.browserPath; also set external evaluator `V2_BROWSER_PATH` |

Different cohort labels alone do not prevent ID collisions in the same batch. Use a fresh batch and distinct IDs for new attempts.

~~~sh
export V2_BROWSER_PATH="/Applications/Opera.app/Contents/MacOS/Opera"
node execution/run-suite.mjs --batch reproduction-01 --cohort baseline-v1 --mode smoke --consumer "$ab_consumer" --cases AB --repeats 1 --concurrency 1
node execution/run-suite.mjs --batch reproduction-01 --cohort browser-opera-v2 --id-offset 200 --mode smoke --consumer "$c_consumer" --cases C --browser-path "$V2_BROWSER_PATH" --repeats 1 --concurrency 1
node execution/run-suite.mjs --batch reproduction-01 --cohort baseline-v1 --mode formal --consumer "$ab_consumer" --cases AB --repeats 3 --concurrency 2 --model gpt-6.2-astra --effort xhigh
node execution/run-suite.mjs --batch reproduction-01 --cohort browser-opera-v2 --id-offset 200 --mode formal --consumer "$c_consumer" --cases C --browser-path "$V2_BROWSER_PATH" --repeats 3 --concurrency 2 --model gpt-6.2-astra --effort xhigh
node execution/run-suite.mjs --batch reproduction-01 --cohort baseline-v1 --mode reuse --consumer "$ab_consumer" --cases AB --repeats 1 --concurrency 1 --model gpt-6.2-astra --effort xhigh
node execution/run-suite.mjs --batch reproduction-01 --cohort browser-opera-v2 --id-offset 200 --mode reuse --consumer "$c_consumer" --cases C --browser-path "$V2_BROWSER_PATH" --repeats 1 --concurrency 1 --model gpt-6.2-astra --effort xhigh
~~~

These commands launch real subscribed model work. Together the formal commands schedule 18 A/B plus nine C trials, each potentially containing several sessions; A also has parallel workers. Reuse adds six A/B plus three C tasks. The smoke commands add nine transport checks. They do not replay the superseded C 1.0.1 candidate. Adjust cases, groups, repetitions and concurrency deliberately and record differences. A smaller sample does not support statistical claims.

Cases are a concatenated string such as A or BC; groups are comma-separated. Order rotates by repetition. The recorded target is three repetitions at concurrency two, with shared-host contention explicitly treated as a limitation.

B formal runs terminate a live advanced-stage process, verify tracked processes have stopped, then resume once. Faults target only the isolated trial process tree. Original/Skill use their packaged checkpoints; Loom resumes an eligible existing Run and skips committed Workflow steps. Feature-level progress remains custom professional logic.

The runner skips a completed trial.json. A started.json without a completed trial is reported as an incomplete attempt requiring explicit recovery; rerunning the suite does not erase it. Preserve that evidence. For an independent retry, use a new batch rather than deleting records.

## Independent functional evaluation

The suite invokes external acceptance after formal/reuse execution. To inspect a retained product separately, choose a new output path:

~~~sh
node evaluation/evaluate.mjs --case A --workspace /absolute/retained-product --output /absolute/new-evaluation/A.json
node evaluation/evaluate-reuse.mjs --case A --workspace /absolute/retained-reuse-product --output /absolute/new-evaluation/A-reuse.json
~~~

Replace A with B or C. These are deterministic external checks, not model runs. Reuse includes the baseline contract unless --skip-baseline is explicitly supplied; disclose any exclusion.

For current C, set `V2_BROWSER_PATH=/Applications/Opera.app/Contents/MacOS/Opera` before either deterministic evaluator command. The runner's `--browser-path` selects internal capture; the environment variable selects external capture and is also the runner's fallback. Set both explicitly to the same browser. Opera app 136.0 / engine 152.0.7977.120 has passed the retained fixture probe. A different installed browser creates a changed condition that must be recorded.

## Blinded reviewer loader

Functional acceptance, internal review and subjective quality scores are separate. `evaluation/blind-review-suite.mjs` consumes additional real model sessions and accepts exactly one of `--once`/`--watch`, plus `--max`, `--model`, `--effort`, `--cohort`, `--output-dir` and `--concurrency` (1 or 2).

The authoritative recorded directory is evaluation/blind-v2/, revision executable-modes-and-task-v2. Its 27 completed reviews preserve original executable bits in read-only copies, retain public TASK.md dependencies and disclose intentional omissions. The old blind/ (24 reviews) and blind-v2-pre-task-retention/ (six reviews) remain historical evidence and are not pooled. The model sees neither earlier scores nor group labels; functional evidence is intentionally supplied and may anchor judgment.

To independently reassess the recorded flat C cohort, choose a fresh output directory:

~~~sh
node evaluation/blind-review-suite.mjs --once --cohort browser-opera-v2 --max 9 --output-dir evaluation/blind-reassessment-01 --concurrency 1 --model gpt-6.2-astra --effort xhigh
~~~

This launches new model work on retained formal products; it does not rerun generation or assess a named generation batch. `--output-dir` resolves relative to the caller's working directory and owns the mapping, opaque copies, reviews and logs. It defaults to evaluation/blind-v2/; legacy evaluation/blind/ is rejected, and a mapping with an older evaluation revision is rejected. Never reuse the completed authoritative directory for a new comparison. `--max` is the selected cohort's terminal-review target, including retained completed/failed reviews, not a number of additional reviews. Do not run two dispatchers against the same output directory.

The current loader still scans only `results/formal-.../trial.json`. Its `--batch` option is an **alias for the cohort filter**, not the runner's named result directory; when both are supplied their values must agree. `--output-dir` changes assessment storage, not the source trial namespace, and does not make `results/reproduction-01/` eligible. A fresh named batch supports generation and functional evaluation above; its blinded assessment still requires a matching source-loader arrangement. Do not move products into old IDs, delete mappings, or pass a runner batch name expecting directory selection. A standalone reassessment can be joined to the flat results with `node execution/aggregate.mjs --blind-dir blind-reassessment-01`; this rewrites the flat derived aggregate, so preserve its prior snapshot first.

## Aggregation and model-context verification

~~~sh
node execution/aggregate.mjs --batch reproduction-01
python3 execution/verify-model-metadata.py
~~~

Aggregation invokes no model. It reads completed trials and writes results/reproduction-01/raw-results.json, raw-results.csv and reports/reproduction-01/aggregate.json. A running trial is not silently counted as success. Subjective data defaults to evaluation/blind-v2/mapping.json; `--blind-dir NAME` selects another single directory name beneath evaluation/. It is not an arbitrary path or a request to launch reviews. Named batches do not join the current flat mapping.

Without `--batch`, aggregation reads the recorded flat namespace, including initial A/B and revised C IDs. It groups completed records by execution type, case and group, and retains cohort/package-version labels; inspect those labels before interpreting combined summaries. The current intended formal comparison is A/B 1.0.0 plus C 1.0.2, not all historical attempts treated as equivalent samples.

Records with `started.json` and `aborted.json` are exposed as `aborted_attempts`, with observed sessions, token/tool usage, duration until abort and snapshot paths. They stay outside completed revised-cohort quality averages while retaining attempted-work cost. Incomplete attempts without an abort record remain separate. These are resource measurements, not an inferred monetary bill.

The reporting code derives metrics from retained session logs and preserves original values as `source_record_metrics`; it does not rewrite original `trial.json`, initial C abort records or model traces. Missing interrupted usage remains unknown. The raw CSV contains completed trials; consult the JSON's separate abort/incomplete arrays for the full attempt ledger.

Keep execution_type separate: real_model, real_model_smoke and real_model_reuse. Agent-reported success, runtime status, self-tests, internal review and independent acceptance are distinct fields. Completed sessions do not count underlying model API requests. Interrupted-session usage may be incomplete; missing data must not be interpreted as zero usage.

The metadata verifier matches recorded thread IDs to local Codex turn_context records and writes audit/model-verification.json. It does not read credentials or certify an exact provider snapshot. At this documentation checkpoint it scans the original 2026-12-10 and 2026-12-11 session directories, scans this experiment's metadata, and has no --batch/output option. Preserve its existing output before rerunning. Absence of a match on another date does not establish a model mismatch; inspect the current script before later-date reproduction.

## Final mechanism verification and Git archival

The retained `audit/mechanism-verification.json` was produced after all 27 formal and nine reuse trials completed and before copied Git metadata was archived. It records 177 distinct session IDs and checks the copied repository indexes where required. This timing matters: `execution/archive-git-evidence.mjs` subsequently exported and verified 38 bundles, covering the completed product snapshots and two interrupted C snapshots, then removed only their copied `.git` directories from results/artifact and artifact-at-abort. Live project repositories were not changed.

Use `reports/git-evidence-archiving.json`, the adjacent bundles/history logs and the saved mechanism report for post-archive review. Do not interpret a later verification attempt's missing copied index as an original mechanism failure. For new work, perform mechanism verification before final archival and preserve both receipts. The archival helper retains existing manifest records when appending, but the recorded archival pass ran once; do not rerun it merely to refresh a receipt or overwrite prior evidence. Its later manifest-preservation adjustment received syntax checking only, not another archival execution.

## Rebuild or inspect archives

Use frozen tgz files for an exact reproduction. The deterministic archive verifier checks their recorded hashes and metadata:

~~~sh
node packaging/verify-archives.mjs
~~~

It rewrites distribution/archive-verification.json with a new timestamp. Preserve the earlier receipt if retaining multiple verification runs.

Source reconstruction is separate. In a copied experiment/workspace, install the repository's locked dependencies, then build the matching framework packages using their current Bun package scripts in dependency order: SDK, Compiler, Kernel, CLI. From the repository root:

~~~sh
bun install --frozen-lockfile
bun run --cwd packages/loom-sdk build
bun run --cwd packages/compiler build
bun run --cwd packages/kernel build
bun run --cwd apps/cli build
~~~

Then, from that copy's experiment directory:

~~~sh
node packaging/build.mjs
node packaging/verify-archives.mjs
~~~

build.mjs writes package sources, runs three Loom checks/builds, packs nine capabilities and four frameworks, and replaces that copy's inventory. It invokes no model and does not publish. --prepare-only writes source editions without check/build/pack. Never rebuild over the frozen baseline referenced by trials; retain separate archive/resource hashes for a new implementation.

That script reconstructs the initial 1.0.0 distribution. Current C 1.0.2 has a separate lineage from the finalized 1.0.1 archives. Its exact reconstruction scripts are:

~~~sh
node execution/amendments/browser-host-2026-12-11/package-revision/build.mjs
node execution/amendments/browser-host-2026-12-11/package-revision-1.0.2/build.mjs
~~~

Use those only in a separate reconstruction tree with unused output directories and the required predecessor archives, following the revision READMEs. They write source copies, archives and fresh consumer installations. Existing `package-revision/`, its `pre-save-condition-review/`, and `package-revision-1.0.2/` are retained evidence, not rebuild destinations for this active experiment. Reproduction normally installs their existing archives instead.

## Reading a trial

| File | Meaning |
| --- | --- |
| input.json | Exact task, model settings and isolated paths |
| started.json | Attempt began; not completion evidence |
| aborted.json and artifact-at-abort/ | Explicitly stopped attempt and retained intermediate product; not a final professional outcome |
| logs/*.prompt.txt, *.jsonl, *.meta.json | Role prompts, real Codex events and reported usage |
| launch-*.stdout/stderr | Actual harness/controller process output |
| before-interruption.json and interrupted-process.json | Fault and pre-restart evidence where applicable |
| kernel.json | Loom Run, executions, steps and history when available |
| external-evaluation.json | Independent objective acceptance |
| trial.json | Consolidated result with failures/recovery, cohort and recorded package/resource identity where available |
| artifact/ | Generated software; never seed another group's independent trial with it |

Archive installation, transport smoke, product self-tests, framework tests, independent acceptance and blinded subjective assessment answer different questions. Preserve these labels.
