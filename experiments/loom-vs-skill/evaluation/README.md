# Independent outcome evaluation

`evaluate.mjs` exports `evaluate({ caseId, workDir, input })`. It reads delivered artifacts and uses the frozen task contract supplied before results. It does not import group implementations, internal acceptance, model stubs, runtime status or the external Loom executor.

For `long-running-agents` (`B`), a fresh Node process imports the delivered `ledger.mjs` and tests CSV parsing, exact integer cents, malformed data, header-only input, refunds, zero totals, arbitrary category names, deterministic property samples and report coverage. The evaluator also reads `progress.json`, `delivery.json` and `stage-1.mjs`, `stage-2.mjs`, `stage-3.mjs`. The subprocess receives no inherited credentials, has a 5-second deadline and a bounded result channel. This is independent verification of trusted generated code, not a hostile-code security sandbox or proof of process-tree isolation. Existing stage files demonstrate retained artifacts; their presence alone does not prove an actual context reset or recovery.

For `planner-generator-evaluator` (`C`), the evaluator recalculates `seats × monthly × 12 + setup` from the supplied input, filters security and budget constraints, and accepts any cheapest eligible vendor when tied. It checks all vendor costs and source IDs, explicit synthetic-data and tax assumptions, risks, rationale, declared criteria coverage, and the Markdown recommendation. Text checks certify presence only, not reasoning quality or source authenticity. The no-eligible-vendor delivery contract is undefined in this pilot and is reported as unsupported input coverage, not assigned an invented business answer.

The return value distinguishes `passed`, individual checks and `subjective: null`. `requirementCoverage` is the fraction of these checks that pass, not a complete estimate of all possible professional requirements. `criticalDefects` counts failed independent checks; several failing checks can arise from one underlying defect. No subjective model grade is fabricated.

Run the evaluator's adversarial self-checks with:

```sh
node --test experiments/loom-vs-skill/evaluation/evaluate.test.mjs
```

These tests include correct candidates and deliberately wrong candidates. They test the oracle's ability to reject representative counterexamples, not the quality of any experimental group.

The first evaluator integration used `stage-parse.mjs`, `stage-summarize.mjs`, and `stage-report.mjs` because the handoff specified `stage-X.mjs` without fixing the placeholder. The implementation produced numeric stages. Before formal interpretation, the contract was clarified as `stage-1.mjs` through `stage-3.mjs`, and both evaluator and oracle self-checks were corrected. The retained `results/preflight-evaluator-contract-mismatch.json` records that instrumentation mismatch; those missing-filename checks are not evidence of poor business quality.
