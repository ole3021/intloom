# Result interpretation

The records in replay.json, faults.json, live.json and live-v2.json share an execution record layout. Never pool them into one model success rate.

- `caseId`, `groupId`, `runId`, `phase`, `mode`, `revision`: experimental identity. A = custom harness; B = bundled Skill scripts; C = Kernel; D = external interpreter. `formal-*` in replay means a deterministic mechanism repetition, not an independent model trial.
- `model` is the requested model ID; `actualModelVersion: null` means the provider did not disclose an exact resolved version. Replay has no model.
- `configuration`: controlled settings and deviations. C uses an internal test adapter injection seam; the real Kernel still executes package definitions and boundaries. The default Mastra integration is not tested by these comparisons.
- `tokenUsage`: measured Codex CLI usage and counters, or null for no model. `usageComplete` must be true before a usage total is treated as complete. Adapter invocations in replay are not model calls.
- `executionTimeMs`: wrapper wall time including runtime start and stop, excluding external outcome evaluation; do not equate it with model inference time.
- `toolCalls`: wrapper-dependent counters. They are not normalized across hosts. Kernel has null here; detailed EXEs are retained in the run log. Codex host tool calls are separately counted and were prohibited equally in the controlled generator comparison.
- `runtimeReportedSuccess`, `acceptanceResult`, `acceptanceStatus`, `independentEvaluation.passed`: three different conclusions. Acceptance is author-provided executable logic; success is not proof of task quality.
- `independentEvaluation.criticalDefects` counts failed checks, not distinct root-cause defects; `requirementCoverage` is the fraction of this evaluator's checks that pass. Import/file failures can reduce the available checks. Do not compare these as a normalized defect density or total requirement coverage. `subjective: null` is deliberate.
- `humanIntervention: 0`: no human action inside an individual invocation. Human budget approval and agent development/debugging outside a run are separate.
- `cost.actualUsd: null`: actual billing was not available. Sensitivity estimates charge all input, including cache hits, at an assumed USD20/million and output at USD120/million. These are not official model prices. The US$20 admission guard uses this estimate and reserves space; it is not a provider billing cap or hard output-token limit.
- `artifacts`: retained delivered files and SHA-256. `loomPackageHash` hashes sorted compiled paths and bytes; C and D hashes must match within a package revision.

`preflight-evaluator-contract-mismatch.json` preserves a discarded measurement pass: stage filenames were inconsistently specified between producer and oracle. Its failures are measurement defects, excluded from final business success denominators. Logs for the attempt remain retained.

`parallel-agents.json`, `kernel-recovery.json`, `external-recovery.json`, and `natural-language-authoring.json` use task-specific layouts and declare their own scopes. Recovery uses real process death with deterministic model replacements. Natural-language authoring was performed by this agent; runtime calls are deterministic and there is no human-author baseline.
