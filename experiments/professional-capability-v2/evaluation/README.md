# Independent evaluation

The recorded study has 27 completed formal products, nine completed reuse products and 27 completed, assessable independent subjective reviews in `blind-v2/`. Every formal and reuse product passed its fixed external functional checks. Internal acceptance, model self-reports and subjective scores are separate outcomes; see the [final report](../reports/final-report.zh.md).

`task-specifications.md` and `rubric.json` are the public, preregistered contracts for the three cases. Generating agents may receive those files. They must not read or modify `evaluate.mjs`, its runtime datasets, or another run's generated project.

Install the isolated evaluator dependency with `bun install --frozen-lockfile` in this directory. Only browser evaluation uses Playwright Core. Its default browser is the locally installed Opera application (app 136.0, Chromium 152.0.7977.120); set `V2_BROWSER_PATH` to another compatible Chromium executable when reproducing elsewhere. The evaluator never calls a paid model/API.

```sh
node evaluation/evaluate.mjs --case A --workspace /absolute/project --output /absolute/results/A.json
node evaluation/evaluate.mjs --case B --workspace /absolute/project --output /absolute/results/B.json
node evaluation/evaluate.mjs --case C --workspace /absolute/project --output /absolute/results/C.json
```

Run the commands from the experiment root. A/B create temporary input stores outside the generated project; C serves only the selected project on loopback and uses a fresh browser profile. The result includes checks, assertion errors, subprocess evidence, duration and screenshots. Exit 0 means all checks passed; exit 1 retains failure evidence in the JSON. These are deterministic functional evaluations, not additional model trials.

The generic `screenshot-smoke.mjs WORKSPACE OUTPUT_PNG [WIDTH HEIGHT]` renders a page and records browser exceptions. It contains no task-specific acceptance rules, and may be supplied to an internal case-C evaluator. Rendering a screenshot is not professional acceptance.

Subjective assessors should receive opaque artifact IDs, public requirements, the rubric, screenshots and actual interaction evidence. They must not receive experimental group labels, success claims or hidden evaluator implementation. Scores remain null until an independent assessment records specific evidence.

The A runner registers 23 checks, B 24, C 19. Several checks contain multiple assertions, so these counts are checks, not an inflated count of independent experimental samples. An environmental failure is separately recorded and may prevent subsequent checks. Never interpret a browser-launch failure as proof the application is incorrect.

## Effective evaluator revision

The original `freeze.json` and `reuse-freeze.json` remain historical preregistration records and have not been overwritten. A subsequent, independently reproduced static-server MIME defect was corrected before any formal Case C external evaluation completed. The effective external rendering revision is documented in [`amendments/2026-12-11-static-mime-v1/README.md`](amendments/2026-12-11-static-mime-v1/README.md), with original source copies, original and effective SHA256 lists, an exact patch, and a real-browser SVG probe.

The correction changes only resource Content-Type mappings in `evaluate.mjs`, `screenshot-smoke.mjs` and `evaluate-reuse.mjs`. It does not change tasks, selectors, assertions or scoring rules. All formal and reuse Case C external evaluations use the corrected renderer. A/B assertions and their already completed results are unchanged. To reproduce the effective evaluation, verify `after.json`; use the preserved `before/` files only when investigating the original environment defect. The original freeze hashes for these three amended scripts intentionally differ from their effective hashes.

The original distributed 1.0.0 packages and their internal `harness/visual.mjs` remain unchanged. Their screenshot MIME limitation remains part of the baseline evidence. Separately archived C 1.0.2 packages incorporate the documented parent-capture corrections; their source and archives are under [the execution revision](../execution/amendments/browser-host-2026-12-11/package-revision-1.0.2/README.md), rather than the initial cases/ sources. Any feedback or time cost caused by the shared limitation must not be attributed to one packaging format.

The current external evaluator additionally applies [`async-ui-postconditions-v1`](amendments/2026-12-11-async-ui-v1/README.md). This revision waits at most 5 seconds for the same asserted UI results after a single user action, and for a successful persistent mutation to change localStorage before observing its UI or reloading. It does not repeat actions, alter expected values or excuse failures. Invalid input, cancelling edits and duplicating an empty week do not require a storage change. The generic screenshot probe has no product actions; it only records bounded document/image readiness. Verify the current source hashes in that amendment's `after.json`; earlier freeze and MIME-amendment hashes remain preserved historical revisions.

The final Case C cohort uses the [Opera browser-selection amendment](amendments/2026-12-11-browser-opera-v2/README.md). This replaces only the default executable path in the three external browser scripts; `V2_BROWSER_PATH` remains available. The current hashes are in that amendment’s `manifest.json`. The final formal cohort is `browser-opera-v2`, capability version 1.0.2, trial IDs C201–203 per group. Initial C attempts remain aborted diagnostics, and version 1.0.1 has smoke evidence only. They are not pooled into final formal results.

## Authoritative subjective assessment

`blind-v2/` is the authoritative 27-review cohort, using revision `executable-modes-and-task-v2`. Read-only copies retain original execute bits (`original_mode & ~0222`) and the public TASK.md dependency; original-file-modes.json and a neutral omission notice explain the copy. Reviewers receive opaque products, requirements, rubric, redacted functional evidence and C screenshots, but no group identity, self-reports or earlier scores. They inspect source and evidence without executing product tests or feeding findings back into generating agents. A single evaluator model and supplied functional evidence limit independence and may anchor judgment.

The original `blind/` contains 24 superseded assessments whose copy process removed executable bits. `blind-v2-pre-task-retention/` preserves six further assessments made before restoring TASK.md. Neither set enters final quality means; both retain their model cost and original evidence. See the [assessment amendment](amendments/2026-12-11-blind-executable-modes-v2/README.md). No original product was changed to repair the assessment copies.

To reassess existing flat-namespace formal products, use a fresh output directory from the experiment root:

```sh
node evaluation/blind-review-suite.mjs --once --max 27 --output-dir evaluation/blind-reassessment-01 --concurrency 1 --model gpt-6.2-astra --effort xhigh
```

This starts additional real subscribed model sessions. Exactly one of --once/--watch is required; --max counts terminal records in the selected scope. --output-dir controls mapping, copies, assessments and logs, defaults to blind-v2, and does not select input trials. The legacy blind directory and older-revision mappings are rejected. --cohort filters recorded conditions; --batch currently aliases that filter and is not the execution runner's named-results namespace. The loader still reads only results/formal-*/trial.json, not results/BATCH/. Keep that limitation when reproducing a named batch. Never overwrite an existing evidence directory or run concurrent dispatchers against it.

`node execution/aggregate.mjs` joins blind-v2 by default. `--blind-dir NAME` selects a single assessment directory name beneath evaluation/; it neither launches reviews nor accepts an arbitrary output path. Preserve existing aggregates before generating an alternative assessment view. Reuse products have independent functional acceptance but no independent subjective reviews in this study.
