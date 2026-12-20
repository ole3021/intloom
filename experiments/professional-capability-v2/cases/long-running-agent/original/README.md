# Persistent issue-tracker engineering

Build an issue tracker incrementally with persistent progress and resumable stages.

This package includes the professional instructions, role coordination scripts and task requirements. It creates real software by invoking the locally available Codex CLI. Use a separate empty project directory for each independent task. Existing project state is reused only for intentional continuation.

## Requirements

- Node.js 26.13 or later within version 26, Git, and a working Codex CLI authenticated through your existing subscription.
- Permission to create project files and local experimental Git history when `gitCommits` is true.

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
node bin/run.mjs --input input.json
```

The runner waits for the harness. Standard output ends with a JSON summary; detailed prompts, agent events and progress are written to the selected logs directory.

Read the bundled task requirements for exact expected behavior. Supply optional `taskText` for an explicit task adaptation, keeping the capability interface stable. The selected model and effort may be changed without editing package source. Model output, runtime status and independent acceptance are separate facts.

## Results and continuation

The project directory contains the generated product, its own tests and user documentation. The logs directory contains execution evidence. These paths are user-selected and are not embedded in this package. No credentials are distributed.

The issue-tracker workflow has initializer, foundation, advanced and hardening stages. Persistent project progress is read on subsequent stages. The runner accepts `--phase initializer|foundation|advanced|hardening` for explicit stage execution; continue with the same workspace and logs directories.


## Distribution

This is version 1.0.0, intended for local archive distribution in the independent V2 experiment. It is not publicly published. The Original edition is a Reconstructed Original Implementation based on studied engineering methods, not Anthropic's original executable harness.
