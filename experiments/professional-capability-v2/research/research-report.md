# Research basis for professional capability experiment V2

Research date: 2026-12-10 (Asia/Shanghai). This report was created independently for V2. No prior experiment implementation, dataset, evaluator, executor or conclusion was consulted. The repository's `.design-notes/README.md` was read only as its required navigation index; its historical experiment evidence is not a baseline for this study.

This document records source research and proposed mappings. It does **not** claim that the proposed experiments have executed. Execution evidence belongs in the V2 results and reports.

## Source access and interpretation

All three requested articles were accessible and read through their substantive sections and appendices. The second requested engineering URL redirects to the research URL. Public source links were inspected where available. Source descriptions below are paraphrases; no article text or source implementation was copied into experiment code.

| Case | Primary source | Author and publication | Public implementation inspected |
| --- | --- | --- | --- |
| A | [Building a C compiler with a team of parallel Claudes](https://www.anthropic.com/research/building-c-compiler) | Nicholas Carlini, 2026-02-05 | [claudes-c-compiler](https://github.com/anthropics/claudes-c-compiler), project README and directory listing |
| B | [Effective harnesses for long-running agents](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents) | Justin Young, 2025-11-26 | [autonomous-coding quickstart](https://github.com/anthropics/claude-quickstarts/tree/main/autonomous-coding), README, agent.py, initializer and coding prompts |
| C | [Harness design for long-running application development](https://www.anthropic.com/research/harness-design-long-running-apps) | Prithvi Rajasekaran, 2026-03-24 | The article links an earlier frontend skill and Agent SDK; no complete implementation of its three-role harness was linked in the inspected article. |

GitHub HTML for B's directory failed in the web reader, but its four raw files were readable. The frontend skill link in C failed in the web reader, including its raw URL; the article's description is sufficient to study the reported mechanism, not to claim the linked skill was inspected. GitHub API commit metadata was obtained separately through an ordinary read-only HTTP request. See `sources.json`.

## A — Parallel software engineering

### Observed method

The author investigated autonomous, parallel engineering at compiler scale. The arrangement used a bare Git upstream and independent container clones. Agents claimed task files, synchronized through Git, resolved merges, and restarted in fresh sessions. There was explicitly no orchestration agent. Verification and task decomposition made useful concurrency possible; short test summaries, persistent progress, regression checks, and a known-good compiler oracle helped agents orient and isolate failures. Specialized roles addressed quality and performance. The article also reports limitations in correctness, output efficiency and low-level toolchain coverage. These are the author's reported outcomes, not results reproduced by V2. [Article](https://www.anthropic.com/research/building-c-compiler)

The public repository exposes compiler source, task records and project documentation. Its README warns that model-written code/documentation were not validated and may be wrong; its claims about standalone assembler/linker support differ from the article's reported limitations. Accordingly, neither current README assertions nor the presence of source establishes successful replication of the original harness. The repository is useful evidence of an independently distributed artifact, but this review did not find a complete harness package in the displayed root. [Repository](https://github.com/anthropics/claudes-c-compiler)

### Proposed V2 mapping, not an author claim

Build a small JSON query engine, with a real parser, expression evaluator, collection execution and CLI. Assign independent modules to real coding agents working concurrently in separate Git repositories or worktrees. Use explicit public AST/API contracts, a common initial commit, and local integration history. Require a cross-module integration task, a deliberately conflicting edit in a shared registry or README, and a fresh-context repair session. The conflict must be processed through Git and resolved by an AI agent; a script that simply selects one version would not establish the desired capability.

Suggested functional surface: select/project, filter with operator precedence, grouping and aggregates, stable ordering, limits, missing/null behavior, and useful syntax errors. External tests should combine features rather than only repeat module tests. A second dataset and distinct query workload provide reuse without changing the capability package.

Scale changes: two or three concurrent workers instead of sixteen, a bounded local project instead of a C compiler, and a bounded iteration policy instead of an endless loop. If local worktrees replace containers, report isolation as filesystem/Git isolation, not OS sandbox equivalence. A coordinating integration agent, if introduced, is a V2 adaptation and not a reproduction of the author's decentralized system.

### Mechanisms that must remain visible in evidence

- Real concurrent model activity and independent writable workspaces.
- Task ownership and Git-based exchange/integration.
- At least one actual merge conflict with resolution evidence.
- Fresh-context continuation using persisted project artifacts.
- Independent final acceptance and regression protection.

## B — Long-running incremental engineering

### Observed method

The article addresses lost context, incomplete work and premature completion. An initializer establishes feature requirements, startup instructions and progress history. Subsequent coding sessions implement increments, inspect prior progress, test the existing application and leave a recoverable state. The role distinction primarily comes from initial prompts rather than different underlying tools. Browser-level verification is important because unit/API success does not guarantee an end-user flow. JSON feature records help preserve the intended task. [Article](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents)

The official demo creates a fresh client each iteration. Presence of `feature_list.json` chooses initialization versus continuation; session errors lead to another fresh session. Its default loop has no completion-check break, while `max_iterations` bounds execution. It reports progress rather than providing a separate authoritative external acceptance gate. [agent.py](https://raw.githubusercontent.com/anthropics/claude-quickstarts/main/autonomous-coding/agent.py)

The README describes a runnable Python/Claude SDK demo and restart using the same project directory. It also labels the demo's license section "Internal Anthropic use." V2 should study its design and write original implementation rather than assume unrestricted redistribution. [README](https://raw.githubusercontent.com/anthropics/claude-quickstarts/main/autonomous-coding/README.md)

The initializer prompt creates the initial feature inventory and environment. The coding prompt instructs fresh-context orientation, verification before new work, browser interaction, tightly scoped progress updates, and preservation of test descriptions. These instructions are distinct from deterministic enforcement. [Initializer](https://raw.githubusercontent.com/anthropics/claude-quickstarts/main/autonomous-coding/prompts/initializer_prompt.md), [Coding prompt](https://raw.githubusercontent.com/anthropics/claude-quickstarts/main/autonomous-coding/prompts/coding_prompt.md)

### Proposed V2 mapping, not an author claim

Build a local issue-tracking application with persistent storage, creation/editing, status transitions, priority, filtering/search, and summary counts. Fix the external requirements before implementation and let the initializer expand them into a bounded feature list. Use separate coding sessions for foundational persistence and later user-facing features. Every session starts by reading persisted state and running a baseline test, then records completed work with supporting evidence.

Interrupt a real agent or harness OS process after a known durable checkpoint. Record the process identifier, signal, checkpoint, restart command, and subsequent model session. Resume from disk using the same public interface. A process that merely prints a simulated interruption message does not satisfy this test. Distinguish restarting the harness from recovering the interrupted model context, and distinguish Kernel Run recovery from application-level feature recovery.

Suggested fault extension: deliberately mark one incomplete feature as passing before restart. The external evaluator must reject the false completion and cause correction, without allowing the implementation group to change the external test. The checkpoint corruption is a controlled fault injection; the agent's subsequent actions and software acceptance are real execution.

Scale changes: a compact real app and several sessions rather than hundreds of features over many hours. E2E browser tests should be retained for a web task. If a CLI/service task is chosen instead, state that browser-specific coverage has been replaced with equivalent full consumer flows rather than claiming exact reproduction.

## C — Planning, generation and independent evaluation

### Observed method

The author separates planning, implementation and skeptical evaluation. Explicit design criteria and calibrated examples make subjective judgments more repeatable. The evaluator interacts with the running product through Playwright and returns actionable feedback. The earlier full-stack version negotiated sprint contracts through files. Later experiments with a stronger model removed sprint scaffolding and relied on automatic compaction rather than mandatory resets, while retaining planning and evaluation where they remained useful. Both quality gains and cost/latency trade-offs are reported; further QA gaps remained. Thus the article supports testing which harness components are useful for a particular model, not treating every component as permanently necessary. [Article](https://www.anthropic.com/research/harness-design-long-running-apps)

### Proposed V2 mapping, not an author claim

Build an interactive research reading board or workshop scheduler with create/edit/delete, search/filter, sorting, local persistence, empty/error states, keyboard operation and responsive layout. Require a clear visual concept and a complete user flow. A planner expands the brief into a structured deliverable and acceptance contract. A generator implements it. A separate evaluator examines rendered screens and runs interactions, then supplies structured findings to a corrective generation session.

Use one fixed rubric for all three packaging groups: product usefulness, functional completeness, visual coherence, interaction clarity/accessibility and implementation integrity. Freeze weights and passing thresholds before generating group outcomes. Give generators the same criteria, but keep independent evaluation runs and group labels separate. Screenshots alone establish visual evidence, not interactive correctness; source inspection alone does not establish visual quality.

The internal evaluator used in the feedback loop is part of the tested capability. A second external evaluation must independently score the final product. A group may therefore have runtime success, internal QA success, and external failure simultaneously. Record those distinctions.

Scale changes: bounded local app instead of a professional DAW or game maker, two or three feedback rounds rather than 5–15 design iterations or several hours. The maximum round count is a termination rule, not a success criterion. If a group exhausts it below acceptance, record failure. A new product brief should reuse the same package rather than copied generated UI.

## Cross-case integrity and fairness recommendations

These recommendations are original experimental design decisions, not claims about Anthropic's implementations.

1. Label every Original group **Reconstructed Original Implementation** unless running an identified, inspected original harness unchanged. Reusing concepts or generated product source does not make a harness original.
2. Prefer a controlled packaging comparison with shared professional logic and equivalent prompts, tools, retry policy and model settings. The shared source can be copied into each independent distribution artifact; generated software and run state must never cross group boundaries.
3. Skill may include the entire custom harness, schemas, test runner and persistent state. Do not reduce it to instructions while allowing executable governance for Loom.
4. Freeze external tests and the subjective rubric before observing formal outcomes. Preserve initial failures and subsequent repairs. Report real model runs separately from deterministic package probes and test reruns.
5. Attribute role coordination, prompts, Git ownership, checkpoints and QA logic to their actual owner. Running custom code through a Loom does not turn that code into native Kernel support.
6. Measure host and package costs separately. A model/tool access limitation shared across groups is not a Loom defect. A package-only adaptation is still an engineering cost even if final outcomes match.
7. A small sample can demonstrate successful carriage, distribution or recovery, but cannot establish generally superior quality or statistical significance. Null/missing measurements are preferable to inferred token or cost numbers.

## Original mechanism checklist for the experiment record

| Mechanism | A | B | C | Required V2 evidence |
| --- | --- | --- | --- | --- |
| Role/task specialization | Worker specialties | Initializer/coder | Planner/generator/evaluator | Saved role prompts and real sessions |
| Independent state and handoff | Git/task records | Features/progress/Git | Product contract/QA findings | Actual files read by the next session |
| Concurrency | Core | Optional | Not required for sequential loop | Overlapping A session timestamps |
| Context management | Fresh sessions | Fresh sessions | Version/model-dependent | Session IDs and handoff artifacts |
| Verification | Oracle/regression tests | Consumer E2E | Interactive QA plus rubric | External test and evaluation outputs |
| Recovery | Merge/task continuation | Interrupted process continuation | Feedback correction | Fault records and subsequent actions |
| Final software | Compiler | Multi-feature application | Interactive product | Runnable independently checked artifact |

## Selected V2 plan received from the experiment coordinator

The coordinator selected A: query engine, B: issue tracker, and C: capacity planner. For C, apply the proposed planning/generation/interactive-evaluation loop to a working capacity-planning product, with actual allocation rules and user interaction; the reading-board/workshop suggestions above were initial alternatives, not executed artifacts.

The selected comparison is **Controlled Packaging Comparison**: newly authored shared professional harness logic and equivalent resources are distributed through an independent Original CLI, a full Skill including executable scripts, and a Loom with Code/resources (and, if justified for B, a flat Workflow recovery probe). This design can isolate packaging and runtime-governance differences more fairly. It cannot establish which ecosystem's best-practice implementation performs best. In particular, a portable shared harness may underuse native Codex host coordination or native Kernel orchestration. Those are scope limits to disclose, not evidence that either ecosystem lacks those capabilities.

No implementation or evaluation result is inferred from this research report. Differences between these proposed mappings and the finally executed tasks must be recorded in the experiment's final report.
