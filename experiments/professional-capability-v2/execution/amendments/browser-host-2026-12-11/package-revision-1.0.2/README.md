# Case C browser selection revision 1.0.2

This revision changes only the shared C environment phrase from `installed Brave browser` to `parent-selected browser`, plus package version metadata. It derives from the finalized [1.0.1 revision](../package-revision/README.md), which remains preserved alongside its earlier candidate. Original baseline packages and interrupted trials are untouched.

All other package files are byte-identical to finalized 1.0.1. In particular, capture logic, task specification, rubric, role prompts, professional logic and Codex workspace-write/approval settings are unchanged. Original and Skill change two files each; Loom changes three because its declaration also embeds the package version.

## Selected browser

Use `/Applications/Opera.app/Contents/MacOS/Opera` for both:

- Package input: `browserPath`.
- Independent evaluator environment: `V2_BROWSER_PATH`.

The capture function retains its historical default to preserve its exact 1.0.1 bytes. Revised C execution therefore explicitly supplies Opera and does not use that default.

Opera app version 136.0, engine version 152.0.7977.120 passed one real capture of the independent asynchronous-save fixture, including removal of the save button after commit. It produced one task, Alex load 30, overload true and one task after reload, with no mobile horizontal overflow or page crash. Capture used a fresh temporary browser profile and loopback HTTP; only executablePath changed from the prior launch configuration. No new software, persistent profile, system setting or additional bypass flag was used.

The [Opera probe](../../../../diagnostics/browser-create/opera-fallback/results.json) ran the 1.0.1 capture implementation. That file is unchanged in 1.0.2; this packaging step did not repeat the fixture or invoke a model. Opera succeeded on its first attempt, so Opera Neon and Safari were not attempted.

## Archives and installed consumer

The new prepared consumer is `/tmp/intloom-v2-c-host-browser-1.0.2-jRXN04`. It installs all three new C archives with the original four local framework archives. All 32 capability files match the source/archive inventory and no capability package is a symlink. npm installation took 6,955ms on the current host/cache; this is not a general cold-install benchmark.

| Group | Archive bytes | SHA-256 |
| --- | ---: | --- |
| Original | 15,837 | `e5cde093d02911c9b8ec03db193d863d0f57bd0ed40297a2e239d2ff249b47d2` |
| Skill | 16,829 | `1c429fda7824d6dc0b8620db1827bfc5679fddcb892d5f189e86a6178c29ab90` |
| Loom | 19,205 | `54285933a82ded25c4f3b5a9cc25f69f327b11b1fed6730c9ff4810b253d3a86` |

All three editions have identical shared resources. `main.mjs` SHA-256 is `0e79efa07642d343cf068bf22c4d14f7b1bebf785082c8cf8e5a8e6ecc136366`; `visual.mjs` remains `f44e3273d15b82b0c5dc1b6e8454055ae126c47679fa9b4a98de9641e8027897`.

See [inventory.json](inventory.json) for source, predecessor and installed-file hashes; [build-logs](build-logs/) for unified diffs and npm output; and [build.mjs](build.mjs) for the exact extraction/edit/packing/installation procedure. Main-module syntax checks passed. The package revision did not run real-model smoke, formal products or reuse; those are separate coordinator executions with new IDs and retained evidence.

Preserve these archives and records. Any later rebuild needs its own revision/evidence location. Nothing is publicly published.
