# Parallel engineering mechanism probe

This experiment uses deterministic workers to test Git coordination, integration checks, and process recovery. It does not measure an LLM agent team's productivity or quality.

Group A uses `custom-harness/run.mjs`. Group B ships the same script inside a standalone Skill. Every run creates an independent temporary bare repository and three clones. Workers claim three different modules, compete to push, rebase rejected pushes, verify their own module, and record progress. One worker is terminated after its claim is persisted; a new process recovers from the task file and Git history. The external verifier tests the integrated artifact after the workers have completed.

```sh
node experiments/loom-vs-skill/cases/parallel-agents/custom-harness/run.mjs experiments/loom-vs-skill/logs parallel-A-smoke A smoke
node experiments/loom-vs-skill/cases/parallel-agents/skill/scripts/run.mjs experiments/loom-vs-skill/logs parallel-B-smoke B smoke
node experiments/loom-vs-skill/cases/parallel-agents/run-series.mjs
```

Use a unique run ID to retain every run. The scripts need Git and Node, use no model API or network remote, and leave temporary repositories available at the path in each result. Raw logs are retained in the requested output directory. No commit or push occurs in the IntLoom repository.

`run-series.mjs` preserves and aggregates existing named results; it only executes missing runs. For a fresh run, call either harness command with a new run ID. Do not mistake re-aggregation for fresh execution.

The six integration cases cover totals, empty input, invalid amounts, extra fields, missing amounts, and zero. The external tests do not consume workers' self-reported progress. They are hidden from workers during execution, but all code was authored in one development session, so this is not an organizationally independent review.

Different module claims avoid overlap by construction. This experiment demonstrates competing Git updates, not adversarial exclusion when two agents claim the same module. All workers run on one host without containers. Their process restart is not an LLM context reset. Groups C and D are not executed for this parallel coordination case; see the audit for the distinction between native Workflow scheduling and concurrency implemented by custom Code or an external host.
