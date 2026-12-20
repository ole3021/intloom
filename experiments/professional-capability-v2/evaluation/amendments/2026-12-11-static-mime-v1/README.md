# External static-resource MIME amendment

Amendment ID: `static-resource-mime-v1`. Local date: 2026-12-11 (Asia/Shanghai). This is an evaluation-environment correction, not a relaxation of professional acceptance.

## Independent evidence

No formal product was inspected for this diagnosis and no model was called. A new minimal, valid SVG and HTML fixture was served to real headless Brave Chromium 157.0.8103.79 twice, changing only the SVG response Content-Type:

| Response Content-Type | HTTP status | Image event | Natural size |
| --- | --- | --- | --- |
| `application/octet-stream` | 200 | `error` | 0 × 0 |
| `image/svg+xml` | 200 | `load` | 280 × 100 |

Both requests returned HTTP 200 without console exceptions or failed-network-request events. Merely observing `pageerror` therefore does not detect this defect. The paired probe, response records and screenshots are under `../svg-mime-probe/`. Running the actual preserved and amended `screenshot-smoke.mjs` against the same fixture also produced a broken-image screenshot before and a rendered SVG after; see `before-server.png` and `after-server.png`.

This establishes a server defect capable of causing SVG images to disappear. It does not, by itself, diagnose any particular formal product image, because the diagnosis deliberately did not read those products.

## Scope and versioning

Only the three independent external servers were amended:

- `evaluate.mjs`
- `screenshot-smoke.mjs`
- `evaluate-reuse.mjs`

The change adds standard MIME mappings for SVG, PNG, JPEG, GIF, WebP, AVIF, ICO, WOFF/WOFF2, TTF/OTF and other common static assets, and makes extension lookup case-insensitive. No task requirement, selector, test assertion, acceptance condition or score was changed. `mime-only.patch` and the byte-for-byte reversal check in `after.json` make that scope inspectable.

The original files, `freeze.json` and `reuse-freeze.json` are preserved under `before/`; `before.json` records their hashes and confirms that they matched the original freeze before the amendment. The root freeze files were not overwritten. `after.json` lists the effective source hashes that a reproducer should verify when running current external evaluation.

## Applicability and interpretation

At amendment initiation, the coordinator reported that the first formal C trial was still in its internal evaluation stage and that no formal C external objective result existed. A result-file inventory at amendment completion is recorded in `after.json`. Consequently every formal and reuse C external evaluation uses the same corrected rendering environment. Already completed A/B evaluations and all A/B assertions remain unchanged; no model rerun is required by this MIME correction.

The frozen capability archives and their shared internal `harness/visual.mjs` were deliberately not changed. The internal capture limitation, any erroneous feedback it produces, and any resulting execution time remain baseline limitations and must be disclosed. Such costs cannot be attributed to Original, Skill or Loom packaging. The final blinded visual evaluation receives corrected external screenshots uniformly.

## Verification

- New independent real-browser MIME comparison: hypothesis confirmed.
- Actual original/amended screenshot-smoke scripts: broken versus rendered SVG visually inspected.
- `node --check` passed for the three amended scripts.
- Exact text-delta check confirms that reversing only the MIME dictionary and extension normalization reproduces each original file.
- No model calls, no formal product edits, no framework edits, no capability-archive edits, and no changes to original freeze records.
