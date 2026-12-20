---
name: planner-generator-evaluator
description: Execute the planner-generator-evaluator professional method with persisted artifacts and deterministic acceptance.
---

Read [the professional contract](references/knowledge.md). Use native subagents, task tools and hooks if available. You may run or adapt the bundled scripts; constraints are enforced by scripts, not by this Markdown alone. Each coding or review session must receive the same requirements and only its own prior artifacts. Import the exported `run` function from `scripts/runner.mjs` and supply the host model callback and filesystem/process context; the file is a module, not a command-line runner. See [the host API](references/host-api.md). Do not announce business success until independent tests pass.
