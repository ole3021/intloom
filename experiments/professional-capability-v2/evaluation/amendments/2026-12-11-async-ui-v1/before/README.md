# Independent evaluation

`task-specifications.md` and `rubric.json` are the public, preregistered contracts for the three cases. Generating agents may receive those files. They must not read or modify `evaluate.mjs`, its runtime datasets, or another run's generated project.

Install the isolated evaluator dependency with `bun install --frozen-lockfile` in this directory. Only browser evaluation uses Playwright Core. Its default browser is the locally installed Brave Chromium application; set `V2_BROWSER_PATH` to another compatible Chromium executable when reproducing elsewhere. The evaluator never calls a paid model/API.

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

The frozen distributed capability packages and their internal `harness/visual.mjs` were not changed. Their internal screenshot MIME limitation remains part of the baseline execution evidence. Any feedback or time cost caused by that shared limitation must not be attributed to a particular packaging format.
