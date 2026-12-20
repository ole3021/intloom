# Managing the Local Service: kernel {#kernel}

`kernel` controls the local service for a data directory. The workspace and most run commands connect to it or start it on demand. To check whether it's already running, use `status`.

## Check and Start {#start}

```sh
intloom kernel status --json
intloom kernel start --json
```

`status` only probes the service. `result.status` is `ready` or `stopped`. `start` starts or reuses a service. Check `instanceId`, `kernelVersion`, and `dataDir`, especially when using multiple terminals. All subcommands accept `--data-dir DIR`.

## Stop or Restart {#stop}

Check for active work first, then choose either stop or restart:

```sh
intloom runs --active
intloom kernel stop
intloom kernel restart
```

With active runs or submissions in progress, stop and restart return `confirmation-required` and exit `1`. Usually you should wait for runs to finish. `--force` agrees to cancel **all active runs on this instance**. Pending submissions may also be rejected. To cancel one run, use [cancel](cancel-resume.md#cancel).

For a backup, stop the service and confirm it's stopped before copying the entire data directory. Restarting won't retry failed steps automatically.

## Change the Global Modules Directory {#modules}

The service usually finds global packages with `npm root -g` at startup. If an installed Loom is missing, check which directory the service uses:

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

For `EACCES`, `EPERM`, or `EROFS` during installation, check access to the service's directory and the npm cache. If you need a new prefix, check `intloom runs --active`, wait for all runs to finish and run `intloom kernel stop`. Only after a successful stop, run:

```sh
export npm_config_prefix="$HOME/.local"
npm root -g
intloom kernel start
```

The export applies to this shell. A different directory has its own installed Looms, standalone Loom settings and Loom storage. Install the Loom in the new directory if needed. To keep existing settings, restore access to the original directory instead.

## Troubleshoot Connections {#errors}

The CLI and Kernel can have different package versions if both use local protocol `0.13`. For a protocol mismatch, follow the [version change instructions](../../guide/faq.md#version). Some operations, including [loom upgrade](loom.md#upgrade), also require support from the running service.

For `SQLITE_BUSY`, inspect `error.details.stage` in JSON: `discovery` locates the service, `startup` starts it, and `operation` and `store` refer to runtime operations and data storage. Check the original run before retrying.

The service listens only on this computer and has no additional login check. Use it in a trusted environment. See [Local Data and Security](../../guide/security.md).
