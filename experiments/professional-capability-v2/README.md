# Professional capability comparison V2

This independent experiment compares three ways of delivering the same professional AI engineering methods: a reconstructed original CLI harness, a complete executable Codex Skill, and an IntLoom package. It measures both engineering value and execution outcomes without presuming a winner.

| Case | Software deliverable | Professional mechanism |
| --- | --- | --- |
| A | StreamQL relational query engine and CLI | Two real coding agents in independent Git clones, parallel module work, actual merge-conflict resolution and integration tests |
| B | LedgerIssue persistent issue-tracker CLI | Initializer and fresh coding sessions, feature/progress artifacts, durable checkpoints, real process interruption and continuation |
| C | Weekcraft capacity-planning web application | Separate planner, generator and evaluator, structured handoffs, browser evidence and bounded corrections |

This is a **controlled packaging comparison**. The groups share newly authored professional harness logic and public requirements, but never generated products, execution history or task state. It isolates packaging/runtime differences and does not compare every ecosystem's best possible implementation. Original means Reconstructed Original Implementation, not Anthropic's original executable harness.

## Evidence status

The recorded comparison is complete: 18 A/B formal trials on 1.0.0 and nine C formal trials on 1.0.2 with Opera, nine new-task reuse trials, and 27 authoritative independent assessments in `evaluation/blind-v2/`. All 27 formal and nine reuse products passed their fixed external functional checks. Functional acceptance, internal acceptance and subjective quality remain distinct. Read the [final Chinese report](reports/final-report.zh.md) for the comparison and its limits.

| Check | Observed status and scope |
| --- | --- |
| Current implementation audit | Fresh SDK, Compiler, Kernel and CLI builds; 203 package tests passed, no failures or skips. This is not the root verify suite, cross-platform matrix, remote CI or release verification. |
| Baseline distribution | Nine capability tgz archives and four matching framework archives. Three Looms passed check/build, three Skills passed format validation, and 45 shared-resource archive hashes matched. C revisions have separate archives and inventories. |
| Real package transport smoke | 15 completed suite smoke trials produced the expected marker: nine baseline 1.0.0, three C 1.0.1, and three C 1.0.2. These are transport checks, not professional software samples. |
| Second consumer | Three workspace-write consumers encountered host permission failures. Three separate, explicitly authorized full-host consumers succeeded through public documentation without package changes or repairs. Installation was prepared by a script, not autonomously performed by the consumers. |
| Formal software trials | 27/27 completed with runtime exit 0 and external acceptance: three repetitions per group for A/B 1.0.0 and C 1.0.2. This does not imply every internal evaluator accepted the result. |
| Initial C interruption | Two initial C attempts, Original and Skill, were stopped during the documented browser-host revision. Their failures, partial resource use and intermediate artifacts remain separate evidence. |
| New-task reuse | Nine completed, each passing both baseline and incremental external checks. The packages were unchanged; a new shared taskText supplied the added requirements. Reuse has no independent subjective assessment. |
| Independent blinded assessment | 27/27 completed and assessable in blind-v2, revision executable-modes-and-task-v2. The 24 legacy and six pre-task-retention assessments remain historical evidence and are not pooled. |

The source baseline is Git commit `2919f13e0de843e2c036c3068b5b6e7e2bd01e40`, framework package version `0.6.0` and declaration format `0.6`. The recorded host uses macOS arm64, Node.js 26.13.0, Bun 1.4.4 and Codex CLI 0.174.0-alpha.17. Sessions request gpt-6.2-astra with xhigh reasoning; an exact provider snapshot is not inferred.

See the [implementation audit](audit/implementation-audit.md), [research report](research/research-report.md), [distribution inventory](distribution/inventory.json), [second-consumer report](consumption/second-consumer/README.md) and [engineering economics](reports/engineering-economics.md). Some evidence reports are in Chinese; package READMEs and reproduction instructions are in English.

## Recorded cohorts

| Recorded work | Packages and IDs | Interpretation |
| --- | --- | --- |
| A/B formal comparison | 1.0.0, repetitions 01–03 for each group; 18 completed | Retained initial conditions |
| Current C formal comparison | 1.0.2, cohort `browser-opera-v2`, IDs 201–203 for each group; nine completed | Uniform Opera browser selection and documented host-capture revision |
| Initial C attempts | 1.0.0, Original/Skill ID 01 | Aborted attempts, not completed revised-cohort outcomes |
| C candidate/transport checks | 1.0.1 smoke IDs 101; 1.0.2 smoke IDs 201 | Build and transport evidence only; package preparation is not professional completion |

The pre-review and finalized 1.0.1 candidates are preserved. The [1.0.2 inventory and consumer](execution/amendments/browser-host-2026-12-11/package-revision-1.0.2/README.md), [intervention record](execution/amendments/browser-host-2026-12-11/intervention.json), [browser timing diagnosis](diagnostics/browser-create/report.zh.md) and [internal tool-failure diagnosis](diagnostics/browser-create/internal-tool-failures.zh.md) explain the transition. C's old measurements are not rewritten as revised results. The separate second-consumer study has its own execution ledger and is not added to the 15 suite-smoke count.

Current C source and archives live under `execution/amendments/browser-host-2026-12-11/package-revision-1.0.2/`. The C editions under `cases/` and the original `distribution/` are retained 1.0.0 baselines; do not use them or their historical default Brave selection to reproduce the current C cohort.

The frozen [reuse brief](evaluation/reuse-specifications.json) still contains the pre-revision wording “version 1.0.0 archive.” All three C groups receive that same historical text. Actual formal and reuse package identity is C 1.0.2, established by the run's distribution metadata and archive hashes; the revision is not presented as reuse of the initial C 1.0.0. Reuse changes only generated product code, with no further change to the 1.0.2 capability package. Active prompts and retained evidence are not rewritten to remove this discrepancy.

## Requirements and installation

Use the recorded Node/Bun toolchain, Git and Codex CLI authenticated through an existing ChatGPT subscription. Every real run consumes subscription resources; repeated batches and model evaluations launch additional real sessions. No separately billed model API or service purchase is configured.

Case C uses playwright-core 1.65.2 and the selected Opera executable `/Applications/Opera.app/Contents/MacOS/Opera` (app 136.0, engine 152.0.7977.120). Set both runner `--browser-path` and evaluator `V2_BROWSER_PATH`; direct package input uses `browserPath`. All current C execution explicitly selects Opera. The archived capture's historical default remains unchanged and must not select the browser for this cohort.

Install archives into **new consumer directories outside the repository dependency tree**: baseline A/B 1.0.0 and revised C 1.0.2 use separate installations. Follow the [archive instructions](distribution/README.md) and [two-consumer installation example](execution/README.md#install-independent-consumers). Both use matching local framework overrides. The recorded current C consumer is `/tmp/intloom-v2-c-host-browser-1.0.2-jRXN04`; a reproduction creates its own path. Do not replace an installation while its trials are active.

## Run or inspect

Commands run from this experiment directory. Replace the batch ID and consumer path with new values; do not reuse an ID that already contains evidence.

~~~sh
export V2_BROWSER_PATH="/Applications/Opera.app/Contents/MacOS/Opera"
node execution/run-suite.mjs --batch reproduction-01 --cohort baseline-v1 --mode formal --consumer /absolute/new-ab-consumer --cases AB --repeats 3 --concurrency 2 --model gpt-6.2-astra --effort xhigh
node execution/run-suite.mjs --batch reproduction-01 --cohort browser-opera-v2 --id-offset 200 --mode formal --consumer /absolute/new-c-consumer --cases C --browser-path "$V2_BROWSER_PATH" --repeats 3 --concurrency 2 --model gpt-6.2-astra --effort xhigh
node execution/run-suite.mjs --batch reproduction-01 --cohort baseline-v1 --mode reuse --consumer /absolute/new-ab-consumer --cases AB --repeats 1 --concurrency 1
node execution/run-suite.mjs --batch reproduction-01 --cohort browser-opera-v2 --id-offset 200 --mode reuse --consumer /absolute/new-c-consumer --cases C --browser-path "$V2_BROWSER_PATH" --repeats 1 --concurrency 1
node execution/aggregate.mjs --batch reproduction-01
~~~

The suite runs external functional acceptance after formal/reuse execution. Runtime completion, author self-tests, internal evaluation and independent acceptance are separate. Reuse applies the same frozen packages to added requirements in new projects, not to another group's previously generated product.

The [execution guide](execution/README.md) documents smoke commands, direct input, deterministic evaluation, archive reconstruction, model-metadata verification and evidence-preserving continuation. Runner `--batch` isolates directories, `--cohort` labels conditions, and `--id-offset` changes run IDs. The blind loader's `--output-dir` selects a separate assessment directory; its `--batch` still aliases a cohort filter and does not load named result directories. Aggregation defaults to blind-v2 and accepts `--blind-dir NAME` for a directory beneath evaluation/. Read these distinct semantics before reproducing assessment.

## Evidence ownership

| Location | Responsibility |
| --- | --- |
| research/ | Original sources and mapping from reported methods to this experiment |
| audit/ | Baseline revision/environment, framework source evidence, fresh test logs and model-context verification |
| execution/protocol.json | Comparison conditions, role structure, repetition target and interruption policy |
| evaluation/task-specifications.md and rubric.json | Public task contracts and shared quality criteria |
| evaluation/evaluate.mjs and evaluate-reuse.mjs | Independent functional acceptance; not supplied to generating agents |
| harness/ | New professional logic and the separate experiment Kernel controller |
| cases/ | Nine baseline 1.0.0 source editions and consumer documentation; revised C is under execution/amendments/ |
| distribution/ | Frozen local archives, hashes, file inventories and build diagnostics |
| execution/amendments/ | Intervention evidence, preserved C candidates, revised archives and independent consumers |
| consumption/ | Independent installation and second-consumer evidence |
| results/ | Recorded flat-namespace cohorts, trial/model records, copied products and explicit abort records |
| results/BATCH/ | Additional named batches and their raw aggregate data |
| reports/ and reports/BATCH/ | Derived comparisons of completed trials |
| evaluation/blind-v2/ | Authoritative 27 opaque reviews, mapping, assessments and model traces, preserving executable bits and public TASK.md dependencies |
| evaluation/blind/ and evaluation/blind-v2-pre-task-retention/ | Superseded 24 and six assessments; retained costs and evidence, excluded from final quality averages |
| evolution/ | Separate contract-evolution probes, not formal software samples |

Each trial retains its input, start record, launch output, model prompts/events/metadata, external evaluation, summary and artifact. Intermediate failures and interrupted attempts remain evidence. Missing usage, provider versions and underlying request counts remain unknown.

Aggregation keeps `aborted_attempts` separate, including observed session/token/tool use and time until interruption. They do not enter completed revised-cohort quality averages, but their resource cost remains visible. Metrics are derived from retained logs without rewriting the original `trial.json` or abort evidence.

Final mechanism verification ran before Git archival and inspected the copied repositories: 27 formal plus nine reuse trials, with 177 distinct recorded session IDs. Then 38 copied product snapshots, including the two interrupted C snapshots, exported and verified Git bundles before their copied `.git` directories were removed. Live execution repositories were untouched. Consult [mechanism evidence](audit/mechanism-verification.json) and the [archival manifest](reports/git-evidence-archiving.json); a later absence of copied indexes is the documented archival state, not evidence that the original integration failed.

## Independence and preservation

No prior experiment implementation, task, data, evaluator, executor or conclusion is reused. Earlier files remain untouched. Framework source is not modified to hide baseline gaps. Everything is local; no parent-repository commit, push or public release is part of reproduction.

Git commits are authorized only inside newly created isolated experiment project repositories, where they implement coordination/recovery. That permission does not extend to IntLoom's parent repository or unrelated work.

Every new comparison uses a new batch ID, project workspaces and result namespace. Never delete start records, failed trials, logs, artifacts or Kernel data to make a retry appear fresh. Never overwrite an archive referenced by recorded trials; retain its hash and create a separate build/version when changing implementation.
