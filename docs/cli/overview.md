# Introducing the Intloom CLI {#cli}

The Intloom CLI lets you use Intloom in a terminal. Open the workspace to navigate with your keyboard or enter commands directly. Both modes share runs, model settings, and records on the same computer when using the same data directory.

## Start with the Interactive Workspace {#workspace}

If you haven't installed Intloom yet, follow the [Quick Start](../guide/quick-start.md). Then open a terminal and enter:

```sh
intloom
```

The workspace opens in Run Session. Press `n` to browse Looms, Space to find actions, and `Esc` to go back. See the [workspace overview](workspace/start.md) and [navigation guide](workspace/navigation.md) to move between lists, forms, and details.

## When Should I Use Commands? {#commands}

For a quick look at recent runs, enter:

```sh
intloom runs
```

You can also start a run with a command and read its result in the workspace. For automation, start with [command basics](commands/basics.md) and [scripts and JSON output](commands/scripts.md).

## Find a Task {#tasks}

| I want to… | Where to start |
| --- | --- |
| Run a Loom for the first time | [Fill out Run Setup](workspace/setup.md) |
| Use Looms in an existing directory | [Initialize a project and add Looms](../reference/intloom-json.md#init) |
| Switch models or accounts | [Configure models](workspace/models.md) or [manage connections](workspace/providers.md) |
| Find a recent run and check progress | [List runs with `runs`](commands/state.md#runs), then [check `state`](commands/state.md#snapshot) |
| Check whether a submission went through after a disconnect | [Use the request ID to look up the `receipt`](commands/receipt.md) |
| Find out why a completed run produced no file | [Read the response and file receipts with `result`](commands/result.md#ready) |
| Continue after a failed step | [Check whether the run supports `resume`](commands/cancel-resume.md#resume) |

## Develop Your Own Loom {#development}

Use `intloom dev` for [creating a source package](dev/init.md), [checking it](dev/check.md) and [building it](dev/build.md). Then [run the local build](dev/run.md). For guidance on design and implementation, see the [Loom Developer Guide](../develop/setup.md).
