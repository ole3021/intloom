# Host API

Install the declared `zod` dependency in this Skill directory. Import `run` from `scripts/runner.mjs`. Call `await run({ input, knowledge, invokeAgent, context })`, where `knowledge` is the UTF-8 contents of `references/knowledge.md`.

`invokeAgent({prompt,instructions})` returns `{text}` with the model final JSON text. Use fresh model context for each call and preserve the supplied task material. The host owns model selection, budgets, cancellation and usage accounting.

`context.fs.read({path})` returns UTF-8 text; `write({path,content})` writes intermediate files; `save({path,content})` creates a delivery file and rejects an existing path. `context.process.run({command,args,cwd,timeoutMs,maxOutputBytes})` returns `{exitCode,stdout,stderr,status}` and enforces the requested deadline. For trusted experiment code use only a sanitized child environment; this contract does not supply a hostile-code sandbox. All task paths are absolute and belong to this invocation's working directory.

The input Schema is exported from `scripts/domain.mjs`. The host should report thrown schema/acceptance errors as failure and run independent evaluation separately. If present, `scripts/resume.mjs` exports the explicit checkpoint recovery path; it does not recover arbitrary side effects or carry a global budget across restarts.
