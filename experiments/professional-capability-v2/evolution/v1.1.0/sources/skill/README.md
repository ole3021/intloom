# Parallel query-engine engineering

Build and integrate a query engine with independent coding agents.

This package includes the professional instructions, role coordination scripts and task requirements. It creates real software by invoking the locally available Codex CLI. Use a separate empty project directory for each independent task. Existing project state is reused only for intentional continuation.

## Requirements

- Node.js 26.13 or later within version 26, Git, and a working Codex CLI authenticated through your existing subscription.
- Permission to create project files and local experimental Git history when `gitCommits` is true.

No Anthropic API key or separately purchased model API is required. Model availability and subscription limits remain those of your Codex account. Generated products need no network at runtime.

## Use

Create `input.json`:

```json
{
  "caseId": "A",
  "workspace": "/absolute/project",
  "logs": "/absolute/logs",
  "model": "gpt-6.2-astra",
  "effort": "xhigh",
  "gitCommits": true
}
```

Create the workspace and logs directories, then run:

```sh
node scripts/run.mjs --input input.json
```

The runner waits for the harness. Standard output ends with a JSON summary; detailed prompts, agent events and progress are written to the selected logs directory.

Read the bundled task requirements for exact expected behavior. Supply optional `taskText` for an explicit task adaptation, keeping the capability interface stable. The selected model and effort may be changed without editing package source. Model output, runtime status and independent acceptance are separate facts.

## Results and continuation

The project directory contains the generated product, its own tests and user documentation. The logs directory contains execution evidence. These paths are user-selected and are not embedded in this package. No credentials are distributed.

A fresh task uses a new workspace. Do not copy another run's generated product or state into it.

## Install as a Codex skill

Extract the npm archive, then place the entire package directory under a discoverable skills directory using the name `parallel-agent-engineering`. Keep `SKILL.md`, scripts, harness and references together. Invoke `$parallel-agent-engineering` with the task input. Direct CLI use above is also supported. Archive installation and CLI execution do not by themselves prove automatic skill discovery; that is a separate host check.

## Distribution

This is version 1.1.0, intended for local archive distribution in the independent V2 experiment. It is not publicly published. The Original edition is a Reconstructed Original Implementation based on studied engineering methods, not Anthropic's original executable harness.

## Version 1.0.1

The integrator now receives explicit instructions to include minimal public API examples and document null handling. Existing input fields, output shape and usage commands are unchanged.

## Version 1.1.0

This isolated evolution package adds an independent final Reviewer after integration. Delivery requires passing the generated regression suite with Bun, explicit Node consumer-query checks, and the Reviewer gate. Install Bun 1.4.4 or a compatible version on PATH in addition to Node, Git and Codex. The public input fields, output schema and query-engine contract remain unchanged. Node remains the production runtime; Bun replaces only the package's internal regression-test command. Review failures are reported and are not silently repaired.
