# Persistent issue-tracker engineering

Build an issue tracker incrementally with persistent progress and resumable stages.

This package includes the professional instructions, role coordination scripts and task requirements. It creates real software by invoking the locally available Codex CLI. Use a separate empty project directory for each independent task. Existing project state is reused only for intentional continuation.

## Requirements

- Node.js 26.13 or later within version 26, Git, and a working Codex CLI authenticated through your existing subscription.
- Permission to create project files and local experimental Git history when `gitCommits` is true.
- A compatible IntLoom CLI/Kernel 0.6.0 installation. The supplied local framework archives support offline framework installation; third-party dependencies still need to be installed.

No Anthropic API key or separately purchased model API is required. Model availability and subscription limits remain those of your Codex account. Generated products need no network at runtime.

## Use

Create `input.json`:

```json
{
  "caseId": "B",
  "workspace": "/absolute/project",
  "logs": "/absolute/logs",
  "model": "gpt-6.2-astra",
  "effort": "xhigh",
  "gitCommits": true
}
```

Create the workspace and logs directories, then run:

```sh
intloom run ./node_modules/@professional-v2/long-running-agent-loom --input-file input.json --work-dir /absolute/project --data-dir /absolute/kernel-data --json
```

The command returns a Run ID. Use `intloom result RUN_ID --data-dir /absolute/kernel-data --json` to read the final outcome; query again while it is not ready. Keep the data directory to retain history. A completed process does not prove professional acceptance.

Read the bundled task requirements for exact expected behavior. Supply optional `taskText` for an explicit task adaptation, keeping the capability interface stable. The selected model and effort may be changed without editing package source. Model output, runtime status and independent acceptance are separate facts.

## Results and continuation

The project directory contains the generated product, its own tests and user documentation. The logs directory contains execution evidence. These paths are user-selected and are not embedded in this package. No credentials are distributed.

The issue-tracker workflow has initializer, foundation, advanced and hardening stages. Persistent project progress is read on subsequent stages. An eligible interrupted Workflow can be explicitly resumed through the IntLoom Run API/CLI; Kernel skips committed steps, while the bundled harness owns feature-level progress.


## Distribution

This is version 1.0.0, intended for local archive distribution in the independent V2 experiment. It is not publicly published. The Original edition is a Reconstructed Original Implementation based on studied engineering methods, not Anthropic's original executable harness.
