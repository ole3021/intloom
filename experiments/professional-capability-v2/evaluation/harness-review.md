# Harness review before formal trials

This was a read-only experimental-development review, not a formal independent outcome assessment. The reviewer inspected `harness/main.mjs`, `agent.mjs`, `visual.mjs`, `kernel-driver.mjs` and `execution/run-suite.mjs` without reading generated trial artifacts or previous experiments. The final subjective assessment must use a fresh, blinded context.

## Findings and observed changes

| Finding | Resolution visible in current source |
| --- | --- |
| Planner/evaluator handoffs accepted malformed fields or contradictory acceptance | Planner shape and evaluator shape, score range and critical/major-defect acceptance contradictions are now checked at the boundary. Browser-unavailable acceptance or visual scores are rejected. |
| Any nonzero Git merge result was counted as a conflict | The harness now reads actual unmerged paths with `git diff --name-only --diff-filter=U` and rejects other merge failures. |
| Kernel snapshots could be committed into the generated product | `.gitignore` now excludes `.v2-kernel.json` and its temporary files. The snapshot remains in the working directory; remove runtime metadata from blinded assessor input. |
| Passed-check count read a boolean | The suite now reads `passedChecks` and requires evaluator success, zero process error and positive check count. |
| An old advanced-session start could trigger interruption of a later phase | The injection condition now probes the target PID and excludes completed meta/turn evidence. |
| Restarting an incomplete suite could silently reuse state as a new trial | Existing started-but-unfinished trials are now explicitly reported as requiring recovery, rather than re-entered as fresh trials. |
| Interrupted sessions without final metadata disappeared from accounting | Started and completed session counts are both retained, and missing usage is marked partial/unknown. |
| Original/Skill had weaker stop evidence | The suite now probes the controller process group, targeted Codex PID, and any recorded Kernel processes; restart is withheld unless they are absent. The Kernel driver separately checks recorded process absence before `processesStopped:true`. |
| Case C internal acceptance was read from an unrelated test file | The suite now reads the last PGE review separately from external functional acceptance. |

`node --check` passed for the reviewed scripts. Public task specifications and rubric copies matched their independent originals at review time. A raw import of the sibling development `harness/visual.mjs` could not resolve Playwright, but this is not a formal installed-package blocker: the parent confirmed formal C packages declare and install `playwright-core@1.65.2`. Formal installed execution remains the relevant evidence.

## Limits to retain in reporting

- Case A is a centrally assigned two-worker reconstruction with an integrator and an injected real Git conflict. The role marker files do not demonstrate a decentralized task-lock acquisition protocol. A process-level restart of the whole A harness is not supported or claimed.
- Formal Skill trials call the packaged custom-harness script directly. They support a controlled packaging comparison, not a complete best-practice comparison of native Skill discovery and host orchestration. Separate fresh-consumer Skill invocation can add consumer evidence.
- A stopped process group and recorded PID prove only the observed stop boundary, not the absence of every possible independently detached tool process. Preserve concrete stop probes and report their scope.
- These source fixes and syntax checks are not formal execution results. Actual model work, interruption, recovery, runtime success, internal acceptance and external acceptance must remain separate observations.
- No framework change, generated-product repair, model trial or subjective score was performed by this review.
