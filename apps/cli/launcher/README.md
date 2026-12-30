# intloom

Requires Node.js 26.4.0 or later on macOS or Linux. Check `type -a int intloom` for existing commands or aliases before installing. Use a separate installation prefix if a name is taken. Install with `npm install -g intloom` or `bun add -g intloom`. Keep npm available for Loom installations. Run `intloom` for the terminal workspace or `intloom --help` for commands. Use `--json` in scripts.

The shortcut `int` runs the same CLI as `intloom`, with the same configuration, Kernel, history and data directory. For example, `int runs` lists the same Runs as `intloom runs`. Use `intloom` in scripts and `npx intloom` for one-off commands. The npm package named `int` is unrelated.

Try `npx intloom run @intloom/hello-loom` to get a greeting in your terminal. Foreground Runs let you answer questions and see results directly. In scripts, `run --json` waits for completion or a request for attention. Remove `--wait` from older `run` commands. Use `run --detach --json` for an immediate receipt and `intloom wait RUN_ID` to check the same Run later. Pressing Ctrl+C stops waiting. The Run can still incur charges until it ends or you cancel it with `intloom cancel RUN_ID`.

For a Loom with several operations, use `intloom loom info NAME` to see which one runs by default. Use `intloom run NAME --entry ID` to choose a different operation. Scripts must include `--entry ID` when there are several operations and no default. The terminal workspace preselects the default and keeps separate input drafts for each operation.

Use `intloom loom install NAME` to install a trusted standalone Loom, or add `--from-global` to import an existing npm installation. `intloom loom versions` shows installed versions and defaults. `intloom run NAME@VERSION` leaves the default unchanged. Review the author's data migration instructions before `intloom loom upgrade NAME`.

CLI 0.9.1 uses Kernel 0.9.1 and can reuse the data directory from CLI 0.8.4. When upgrading from a pre-0.8 Kernel, finish older Runs with the original CLI, stop that service and back up its entire data directory. Use a new `--data-dir DIR` and configure the required models again. Keep the old directory for access through the matching version. Kernel rejects incompatible services and databases. There is no automatic import of prior Runs, settings or Stores.

The launcher includes `@intloom/cli`. Both packages expose the `intloom` command. If you installed `@intloom/cli` globally with npm, let active Runs finish, stop the Kernel, then run `npm uninstall -g @intloom/cli` before installing `intloom`. Keep project-local development dependencies.
