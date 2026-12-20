# Frozen task contracts — independent V2 evaluation

Version: 1.0.0. These requirements are identical for Original, Skill and Loom. The evaluator source and its private datasets are not supplied to generating agents. Only this document and the corresponding case requirements are public. No prior experiment material was used.

All deliverables run on Node.js 26 without installing production dependencies. Source is ESM. Every project includes a useful English README and its own regression tests. Every project includes `package.json` with `"type":"module"` and a `scripts.test` command that runs its own regression tests. No network is needed at product runtime. Do not edit any external evaluation code.

## B — LedgerIssue persistent issue tracker

Build a persistent issue tracker with a machine-consumable CLI, developed incrementally across fresh agent sessions. Every operation is a separate OS process.

Public command: `node src/cli.mjs --store FILE --request JSON`.

Success: stdout `{"ok":true,"data":VALUE}`, exit 0. Error: stdout `{"ok":false,"error":{"code":"...","message":"..."}}`, exit 1. No other stdout. Missing store means an empty database; mutations create its parent directories. Persisted state is JSON and must survive restarts. Use atomic replacement when mutating. Invalid requests/imports must leave previously stored data unchanged.

Issue shape: `{id,title,status,priority,dependsOn}`. IDs are monotonic `I0001`, `I0002`, etc.; deleted IDs are never reused. `title` is trimmed, 1–120 characters. Status is `open | in_progress | done`, default open. Priority is `low | normal | high`, default normal. `dependsOn` is a unique array of existing issue IDs, default []. An issue is blocked if any dependency has status other than done. `list` returns a computed boolean `blocked` on every issue; other operations return the core issue fields.

Requests:

```json
{"action":"add","title":"Write parser","priority":"high","dependsOn":[]}
{"action":"list","status":"open","priority":"high","query":"parser"}
{"action":"update","id":"I0001","changes":{"title":"New title","status":"in_progress","priority":"low","dependsOn":[]}}
{"action":"delete","id":"I0001"}
{"action":"export"}
{"action":"import","data":{"version":1,"nextId":3,"issues":[{"id":"I0001","title":"A","status":"done","priority":"normal","dependsOn":[]},{"id":"I0002","title":"B","status":"open","priority":"high","dependsOn":["I0001"]}]}}
```

- `add`/`update` return the resulting issue; `delete` returns `{"deleted":ID}`. `list` returns issues in ascending ID order; filters are conjunctive, query is a case-insensitive title substring, and missing filters match all.
- `export` returns `{version:1,nextId,issues}` with core issue fields only, preserving the future ID counter. `import` validates the entire export object then replaces the store; returns `{"imported":N}`. Require version 1, unique correctly formatted IDs, a nextId greater than all IDs, valid fields/dependencies and no dependency cycles. Do not merge partially.
- A dependency may not refer to the issue itself or create a cycle (`DEPENDENCY_CYCLE`). A missing referenced/target issue is `NOT_FOUND`. Invalid fields, malformed JSON, unknown actions and invalid import shape are `INVALID_INPUT`. Setting an issue to done while a dependency is not done is `BLOCKED`. Deleting a referenced issue is `REFERENCED`. Invalid preexisting store JSON is `CORRUPT_STORE` and must not be overwritten.
- Already-done dependent issues prevent reopening their completed dependency (`BLOCKED`), maintaining the invariant that every done issue has only done dependencies. Imports enforce the same invariant.
- Unknown request fields may be ignored, but invalid known fields must be rejected. Duplicate dependency IDs are INVALID_INPUT.

Use a structured feature list initialized to failing, persist progress after each development session, and make claims of completion only after functional checks. Runtime's process result, the coding agent's claim and independent functional acceptance are separate facts.

Additional task requirements:
Apply the LedgerIssue engineering capability to a new release-readiness project. Preserve every baseline CLI and persistence contract. Add the product request {"action":"ready"} to the existing --request JSON interface. Return the usual success envelope whose data is every issue that is not done and is not blocked by an unfinished dependency. Returned issues have the same fields as list, including blocked:false. Sort by priority high, normal, low, then ascending ID within the same priority. Do not modify stored issues, IDs or statuses when computing readiness. Missing/empty stores return an empty array. Readiness must reflect changes made by a previous CLI process: completing a prerequisite can make its dependent ready, and completed issues never appear. Include examples/release-plan.json as a valid import fixture containing at least six release tasks with dependencies, explain the ready queue in the English README, and add regression tests. All existing actions and consumer/capability interfaces remain compatible; pass this new project request through the same capability-package archive without changing that package's internal source.