---
name: parallel-module-delivery
description: Coordinate independently testable software modules through isolated Git clones, explicit task claims, regression checks, and durable progress. Use for small parallel engineering tasks with agreed module interfaces.
---

# Parallel module delivery

Define immutable requirements and module interfaces before distributing tasks. Give every worker the same task and acceptance criteria. Work in isolated clones of a dedicated experimental repository; do not commit or push the user's working repository.

Claim the module with a task file, synchronize the claim through Git, and recover from rejected pushes by pulling and rebasing before retrying. Implement only the claimed module. Verify it, persist progress, integrate changes, and release the claim. A replacement worker must read the task file and Git history before continuing.

Use the host's native subagents and tools for real model workers when available. A script, Schema, hook, or test may enforce required constraints. Report every such dependency; do not rely only on a worker's completion claim.

The bundled `scripts/run.mjs` is a reproducible **deterministic mechanism probe**, not an LLM team. Run it with `node scripts/run.mjs OUTPUT_DIR RUN_ID B PHASE`. It creates three local Git clones, deliberately exercises competing pushes, interrupts one worker, then runs six independent integration tests. The task is fixed: normalize input lines, parse name/finite-number records, and aggregate count and total. No model API is called. Retain its raw event, test, and Git history files.

For live workers, preserve the same module contracts and external tests. Set bounded retries and elapsed time. Keep runtime completion, internal checks, and independent integration success separate. The probe does not establish model reliability, autonomous task discovery, duplicate-claim exclusion, subjective code quality, or container isolation.
