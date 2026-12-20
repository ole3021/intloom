# Loom versus Skill: execution and delivery experiment

This directory contains the actual implementations, raw results and reports for the source baseline `2919f13e0de843e2c036c3068b5b6e7e2bd01e40`. No framework source was changed. Start with the Chinese [executive summary](reports/executive-summary.md), then the [comparative analysis](reports/comparative-analysis.md).

The study separates deterministic execution mechanics from real model performance. A is a custom harness; B is an independently packaged Skill with scripts; C runs the compiled Loom through the real Kernel; D runs the exact same compiled package through a generic external interpreter without importing Kernel. C injects the shared model transport through the internal `openRuntime` test seam; it does not validate the default Mastra/provider integration. This is an exploratory study, not a statistically significant benchmark of Agent hosts.

## Requirements and setup

Use this checkout's installed dependencies, Bun 1.4.4 and Node 26.13.0. Other supported Node versions and operating systems were not exercised. From the repository root:

```sh
bun run --cwd packages/loom-sdk build
bun run --cwd packages/compiler build
bun run --cwd packages/kernel build
node experiments/loom-vs-skill/scripts/setup.mjs
bun run --cwd experiments/loom-vs-skill build
```

Setup makes experiment-local dependency links. It does not install global packages, publish, change credentials or alter framework source. The local archive-consumer test separately verifies offline npm installation and definition loading; it is not a release verification.

## Reproduce deterministic experiments

```sh
bun run --cwd experiments/loom-vs-skill test
bun run --cwd experiments/loom-vs-skill faults
node experiments/loom-vs-skill/scripts/recovery-kernel.mjs
node experiments/loom-vs-skill/scripts/recovery-external.mjs
node --test experiments/loom-vs-skill/executor-skill/test/executor.test.mjs
node --test experiments/loom-vs-skill/evaluation/evaluate.test.mjs
node experiments/loom-vs-skill/scripts/distribution.mjs
node experiments/loom-vs-skill/scripts/summarize.mjs
```

Distributable Skills are archived with correctly named root folders in [the Skill manifest](results/skills/manifest.json). Original executed Loom bytes are preserved separately in [the package snapshot manifest](audit/executed-package-snapshots.json); later source-only formatting does not rewrite those execution records.

The [parallel coordination case](cases/parallel-agents/README.md) and [natural-language authoring case](cases/natural-language-authoring/README.md) document their own commands. They run deterministic workers/business rules and do not incur model calls. Runtime databases and temporary working directories live in ignored `runs/`; the necessary sanitized logs and final artifacts are retained under `logs/` and `results/`.

## Real model runs

The completed pilot used the existing authenticated Codex CLI, requested `gpt-6-astra`, and set reasoning to `low` consistently. Every call used a fresh empty directory and only the supplied task material; model tools were disabled equally in all groups. This tests generated content under matched harnesses, not the maximum capabilities of a native Skill host.

```sh
node experiments/loom-vs-skill/scripts/run.mjs --live
node experiments/loom-vs-skill/scripts/run.mjs --live --revision-v2 --case=planner-generator-evaluator
```

These commands consume model quota. They retain the cumulative guard in `logs/live-budget.json`; an exhausted or unsettled guard stops new requests. A future study needs its own approved budget and evidence directory; do not delete old budget/results to silently rerun. The user authorized an estimated US$20 ceiling for this study. Actual billing and resolved model revision were unavailable. The guard uses conservative sensitivity rates, measured usage, request reservations and deadlines; it is not a provider billing cap. See [the result dictionary](results/data-dictionary.md).

The v1 live failures remain in `results/live.json`. The corrected procurement package lives in `cases/planner-generator-evaluator/revision-v2/` and its runs are recorded separately in `results/live-v2.json`. Its fixes change only experiment contracts and role instructions. They do not modify Interloom.

## Evidence map

| Material | Location |
| --- | --- |
| Primary research and extracted methods | [Research report](reports/research-report.md), [sources](research/sources.json) |
| Source audit and executed package tests | [Implementation audit](reports/implementation-audit.md), `audit/`, `logs/audit-*` |
| Frozen professional knowledge and group implementations | `cases/<case>/knowledge.md`, `harness/`, `skill/`, `loom/` |
| Generic external executor and its limitations | [Executor Skill](executor-skill/SKILL.md) |
| Independent artifact checks | [Evaluation](evaluation/README.md) |
| Raw run records and delivery bytes | `results/*.json`, `results/artifacts/`, `logs/` |
| Aggregate metrics and source-size accounting | [Summary JSON](results/summary.json) |
| Fairness review and interpretation boundaries | [Methodology review](reports/methodology-review.md) |
| Specification independence and strategic recommendations | [Independence](reports/specification-independence.md), [Strategy](reports/strategic-recommendations.md) |

All generated artifacts are experiment data, including intentionally failing programs. Treat them as trusted research fixtures only; neither Compiler checks nor this experiment provide a hostile-code sandbox. No API keys, auth configuration or raw provider stderr are intentionally retained.
