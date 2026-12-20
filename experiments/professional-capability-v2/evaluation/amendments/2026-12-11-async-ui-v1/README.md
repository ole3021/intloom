# Bounded asynchronous UI postcondition amendment

Amendment ID: `async-ui-postconditions-v1`. Local date: 2026-12-11, Asia/Shanghai. This changes the evaluator's observation timing, not the requested behavior or success criteria.

## Evidence and cause

The independent diagnostic under `../../../diagnostics/browser-create/` showed that a valid `navigator.locks.request` save can complete after Playwright's `click()` returns. The minimum fixture and isolated intermediate product copies returned zero cards when the original harness counted and reloaded immediately. Uninstrumented controls observed the original required card/capacity state approximately 72–79 ms after clicking and retained that state after reload. These were diagnostic intermediate snapshots, not final product acceptance or model trials.

The frozen internal harness and its capability archives are not modified by this external measurement amendment. Any separate capability/browser-host intervention must be identified by its own version and cohort. The observation race is distinct from a real browser process crash.

## Change

`evaluate.mjs` and `evaluate-reuse.mjs` now use the same bounded read-only postcondition poll: at most 5000 ms, checking again at intervals up to 25 ms and retaining the original assertion error on timeout. Each user action occurs once. Successful add/edit/delete and nonempty duplication wait for a format-independent localStorage snapshot change before observing final UI or reloading. The exact existing card counts, fields, capacities, filters, IDs, weeks and persistence expectations remain the assertions. Invalid inputs, cancellation and empty-week duplication do not require a storage change. Intermediate setup waits prevent the evaluator from entering the next action before the previous requested state is visible.

`screenshot-smoke.mjs` contains no clicks or task acceptance. It only records whether document/images reached loaded-or-failed completion within 5000 ms before taking its generic screenshot; it does not invent an application acceptance condition.

All original source copies and their hashes are in `before/` and `before.json`. The original `freeze.json` and `reuse-freeze.json` remain unchanged. `timing-only.patch` contains the exact code delta. `after.json` contains effective hashes and the result-file inventory. Earlier MIME corrections remain in effect.

## Independent verification

`verify.mjs` compares every original `assert.*(...)` call and every check name with the amended source, parsing balanced call parentheses and quoted strings and normalizing whitespace. The complete multisets match: baseline evaluator 107 assertion calls and 66 named checks across A/B/C; reuse evaluator 58 assertion calls and 14 named checks across A/B/C. No expected value or check name was removed or changed. The identical timing helper is extracted directly from both amended scripts for testing.

A new minimum fixture uses actual Brave Chromium 157.0.8103.79, real `navigator.locks`, and an explicitly synthetic 80 ms delay to make asynchronous completion repeatable. Add, edit, duplicate and delete each reach the original expected DOM and storage states. Reload preserves the result. An intentionally wrong card-count expectation is rejected after approximately 5000 ms with the original `1 !== 99` assertion error; the wait does not manufacture a pass. See `validation.json` and `fixture-after.png`.

The verification uses zero models, reads no final generated product and edits no product or frozen capability. The initial TypeScript-based source-inspection attempt was replaced with a Node-only balanced-call scanner because the installed TypeScript 7 package does not expose the legacy compiler API. This was an auxiliary verifier issue, not a product or browser failure.

At amendment start no formal or reuse C external result existed. If an external C result appears during the amendment window, preserve it under `previous-results/` and rerun its deterministic evaluation uniformly; do not rerun generation or silently replace evidence. Already completed A/B results remain valid because their assertions and execution paths were not changed. Do not start another blinded-review watcher.
