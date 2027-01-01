# Installing and Updating Intloom {#install}

On macOS and Linux, install the Intloom CLI to open a workspace in your terminal or run individual commands.

## Set Up Node.js {#node}

Intloom CLI requires Node.js 26.4.0 or later. Open a terminal and check Node.js and its installation tool, npm:

```sh
node --version
npm --version
```

If they're missing, choose an installation method for your computer and a supported version from the [Node.js website](https://nodejs.org/en/download). Open a new terminal and check the versions again.

## Install and Check the Version {#cli}

Before installing, check `type -a int intloom` for existing programs or shell aliases. If either name belongs to another tool, keep it in place and use a separate installation prefix or `npx intloom`.

```sh
npm install -g intloom
intloom --version
int --version
```

With Bun, use `bun add -g intloom` in place of the npm install command. Keep Node.js and npm available: the CLI runs on Node.js and the local service uses npm for Looms.

The `intloom` package installs both `intloom` and its shortcut `int`. Both should print the same version. You can switch between them in the workspace or on the command line: `int runs` and `intloom runs` use the same Kernel, configuration, history and data directory. Use `intloom` in scripts and `npx intloom` for one-off commands. The npm package named `int` is unrelated.

If installation reports `EEXIST`, check `type -a int intloom` again. In tests with an existing `int` file or symlink, npm 11.20 left both names unchanged. Bun 1.4.4 preserved `int` but created the `intloom` link before reporting the conflict. Check both commands before retrying. Avoid forcing an overwrite.

If you tried Hello Loom with `npx intloom run @intloom/hello-loom`, the greeting appears in the terminal. Use `intloom runs` to find the Run later. Keep the same `--data-dir` if you specified one.

Install only one global CLI. `@intloom/cli` supplies the same `intloom` command for project scripts. If npm reports `EEXIST`, check `command -v intloom` and `npm ls -g --depth=0`. To switch from a separate global `@intloom/cli` installation, let active tasks finish, run `intloom kernel stop`, then `npm uninstall -g @intloom/cli` in its prefix and install `intloom`. Keep project dependencies in place.

If npm reports a permission error, use a directory your account can write to. For a new CLI installation, you can set `export npm_config_prefix="$HOME/.local"` and `export PATH="$npm_config_prefix/bin:$PATH"` in your shell before installing. If the service is already running, [check its directory first](../cli/commands/kernel.md#modules).

Next, [find and install a Loom](find-looms.md). If you followed the [Quick Start](quick-start.md), you can already enter `intloom` to open the workspace.

## Update from an Earlier Version {#update}

Read the release notes for your target version and check compatibility with the Looms you use. With your existing version, check which tasks are still active:

```sh
intloom runs --active
```

When upgrading from CLI 0.8.4, 0.9.0 or 0.9.1 to 0.9.2, keep your data directory and model settings. If you use scripts written for 0.8, review the [script changes](../cli/commands/scripts.md) first.

**Moving from a pre-0.8 Kernel.** Finish active tasks with the original CLI, close the workspace and run `intloom kernel stop`. Back up the entire [local data directory](security.md#where) and any files saved elsewhere. Keep the original directory for use with the matching version. Install the new CLI and specify a new `--data-dir DIR` on each command. Configure the required models again and use Looms built for protocol `0.8`. Kernel rejects incompatible services and databases. There is no automatic import of prior Runs, settings or Stores.

For updates within a compatible series, back up your data, install the new CLI, then check the plan and wait for a safe switch:

```sh
intloom kernel upgrade --plan
intloom kernel upgrade --wait
```

Intloom and individual Looms are updated separately. If you get a version mismatch, see [Common Questions](faq.md#version).
