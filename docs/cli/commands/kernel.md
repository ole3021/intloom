# Managing the Local Service: kernel {#kernel}

`kernel` controls the local service for a data directory. The workspace and most run commands connect to it or start it on demand. To check whether it's already running, use `status`.

## Check and Start {#start}

```sh
intloom kernel status --json
intloom kernel start --json
```

`status` only probes the service. `result.status` is `ready`, `stopping` or `stopped`. `start` starts or reuses a service. Check `instanceId`, `kernelVersion`, `runtimeId` and `dataDir`, especially when using multiple terminals. All subcommands accept `--data-dir DIR`. Only one service can schedule work in a directory.

## Upgrade a Running Service {#upgrade}

Use the new CLI to inspect the running Kernel before changing it:

```sh
intloom kernel upgrade --plan --json
```

`result.status` is `stopped`, `current` or `upgrade-available`. For an available upgrade, review `result.plan.runs` and `result.plan.busy`. The plan leaves the service alone. An idle service can switch automatically when a command needs the new Kernel.

- `intloom kernel upgrade --wait` keeps the service available until the work finishes. Respond to pending questions from a compatible client.
- `intloom kernel upgrade --confirm` authorizes the listed actions. `pause` stops a Workflow attempt. `terminate` cancels standalone Code and Agent runs. `wait` lets work already finishing settle. A `0.6.x` Kernel cannot pause: confirmation terminates **all active runs**, including Workflows.

Retrying an uncommitted step can repeat file writes, Store changes, model charges and external requests. Prefer waiting if you cannot safely repeat the work. If the impact changes or the service is busy, inspect a fresh plan. A script with no confirmation receives `kernel-upgrade-required` when a decision is needed.

The new service attempts to continue only Workflows paused by this upgrade. Check `result.upgrade.resumed` and `result.upgrade.paused` when a report is present. Supply missing environment variables with `intloom resume RUN_ID --env NAME`. User pauses and independent unanswered Workflow questions survive the switch.

## Stop or Restart {#stop}

Check for active work first, then choose either stop or restart:

```sh
intloom runs --active
intloom kernel stop
intloom kernel restart
```

With active runs or submissions in progress, ordinary stop and restart return `confirmation-required` and exit `1`. `--force` agrees to cancel **all active executions on this instance**. Pending submissions may also be rejected. Paused Workflows and dedicated Workflow question waits can remain open while the service is stopped. To cancel one run, use [cancel](cancel-resume.md#cancel).

For a backup, stop the service and confirm it's stopped before copying the entire data directory. Restarting won't retry failed steps automatically.

## Change the Global Modules Directory {#modules}

Intloom manages standalone versions in its data directory. For imports and project fallback, the service normally finds global packages with `npm root -g` at startup. To check that location:

```sh
npm root -g
intloom kernel status --json
```

When `result.status` is `ready`, compare `result.globalModulesDir` with the first command's output. If the field is missing, the service has no global directory configured. A `stopped` service reports no directory.

Restarting a running service keeps its current directory by default. To switch to the directory reported by npm, confirm it contains the packages you want, wait for active runs to finish, then run:

```sh
intloom kernel restart --global-modules-dir "$(npm root -g)"
```

When no service is running, `restart` follows the same directory selection rules as `start`.

For `EACCES`, `EPERM` or `EROFS` during installation, check write access to the reported `packages/` directory and to the npm cache:

```sh
npm config get cache
```

Changing the global npm directory can affect which global packages are available for import. Managed versions and data already imported stay available in the same Intloom data directory.

## Troubleshoot Connections {#errors}

Run operations use protocol `0.16`. Control protocol `1` handles upgrades separately. Older clients cannot automatically downgrade a newer Kernel. For a protocol mismatch, follow the [version change instructions](../../guide/faq.md#version). Use [loom upgrade](loom.md#upgrade) to update an individual Loom.

For `SQLITE_BUSY`, inspect `error.details.stage` in JSON: `discovery` locates the service, `startup` starts it, and `operation` and `store` refer to runtime operations and data storage. Check the original run before retrying.

The service listens only on this computer and has no additional login check. Use it in a trusted environment. See [Local Data and Security](../../guide/security.md).
