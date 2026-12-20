# Case C host-browser revision 1.0.1

This is a separately archived intervention for case C. The original `1.0.0` packages, source editions, installed consumer and interrupted trials remain unchanged. This directory does not replace the initial baseline or turn interrupted work into completed samples.

The parent harness already owned browser capture. This revision clarifies that boundary for every C role, corrects static-resource MIME types, and waits for the existing create/save/reload outcome before capturing it. It adds no role, task requirement, score criterion, external evaluator source or general browser RPC service.

| Change | Scope |
| --- | --- |
| `main.mjs` | Append the same environment instruction in C's common `invoke()` path for planner, generator, evaluator and correction roles. Use Node.js local tests; rely on supplied parent-managed Brave evidence; report unavailable interactions honestly; stop nested Python/ObjC/WebKit/browser startup retries. |
| `visual.mjs` | Serve common image/font MIME types with case-insensitive extensions. After one save click, wait up to five seconds for the same target card, 30h Alex load, overload state and a changed localStorage snapshot; check the persisted state after reload. |
| Package metadata | Set all three package versions, and Loom's declaration package version, to `1.0.1`. |

The original role prompts, professional logic, task specification, rubric and `agent.mjs` remain otherwise identical. `workspace-write`, `approval_policy=never`, model configuration and browser launch arguments are unchanged. Source-level unified diffs are under [build-logs](build-logs/); the exact instruction is [environment-appendix.txt](environment-appendix.txt).

## Artifacts

The [inventory](inventory.json) records baseline archive hashes, new archive hashes, every changed and unchanged file, all shared resources, installation time and installed-file checks. Each source edition was reconstructed from its own frozen baseline tgz. Original/Skill change three files; Loom changes four because its declaration also embeds the version.

| Group | Archive bytes | SHA-256 |
| --- | ---: | --- |
| Original | 15,841 | `a1dcdcfa7da5ab4f3fcd0fed1972e636da613e67cc3277bde78cfa6edd83b141` |
| Skill | 16,832 | `0f7933fbecbc51e9049de241bfb9d131a588bdff47bb5a601e55824539eb6097` |
| Loom | 19,207 | `14acd61a10058838717f7f8e7ce17df335e56c6f676d9049f9274bc2438c4b35` |

All three editions contain identical professional resource bytes. New `main.mjs` SHA-256 is `5c22c5bf7b0337580d091cda60ef119e2c6f3570ef36c72881939db7546c9a24`; new `visual.mjs` is `f44e3273d15b82b0c5dc1b6e8454055ae126c47679fa9b4a98de9641e8027897`. Agent, specification and rubric hashes match the original inventory.

## Independent installation and deterministic validation

Prepared consumer: `/tmp/intloom-v2-c-host-browser-1.0.1-D9KPqq`. It installs the three new C archives and the original four framework archives using npm local-file overrides. Installation took 1,602ms; this includes the current machine's caches and is not a general installation benchmark. No capability package is a symlink, and all 32 installed package files match the archived source inventory.

[verify-capture.mjs](verify-capture.mjs) calls each installed package's actual capture function on an independently authored fixture with asynchronous Web Locks persistence and a save button that is removed after a successful commit. All three captures produced exactly one task, Alex load 30, overload true and one task after reload. An uppercase `.SVG` resource returned `image/svg+xml` and loaded at its actual 280×60 dimensions. Read-only response listeners and an image-dimension observation verified MIME behavior without changing app logic, locking behavior or browser launch arguments. A persisted fixture marker confirms the button was removed before reload; capture never requires that button to survive saving.

The installed Loom module imported successfully and its input schema accepted a valid C input. Syntax checks passed for all changed JavaScript resources. See [capture-verification/report.json](capture-verification/report.json) and per-group screenshots.

These checks invoked **zero models**. They verify installed capture plumbing and package equality, not generated-software completion, professional quality, a full Loom Run, or Skill discovery. New formal C trials require a fresh batch and independent workspaces; the original interrupted samples remain separately recorded.

## Reproduction

[build.mjs](build.mjs) documents extraction, exact edits, diffs, syntax checks, packing and isolated installation. It uses the original frozen `distribution/inventory.json`, never republishes packages and never modifies baseline source editions. Preserve this directory as evidence; use a separate revision location/version before rebuilding. [verify-capture.mjs](verify-capture.mjs) likewise writes verification artifacts, so reruns need a new evidence location.

The first pre-formal 1.0.1 candidate is preserved under `pre-save-condition-review/`. Its wait incorrectly required a surviving enabled save node; review removed that UI assumption before any revised model run. The current candidate instead observes a changed localStorage snapshot and the original card/load/overload state, then verifies those targets after reload. Earlier candidate paths and hashes are historical evidence, not the consumer for the revised formal batch.
