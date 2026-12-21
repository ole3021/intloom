# intloom

Requires Node.js 26.4.0 or later on macOS or Linux. Install with `npm install -g intloom` or `bun add -g intloom`. Keep npm available for Loom installations. Run `intloom` for the terminal workspace or `intloom --help` for commands. Use `--json` in scripts.

If you tried `npx intloom run @intloom/hello-loom`, keep the Run ID from the submission receipt. After installation, use `intloom state RUN_ID` and `intloom wait RUN_ID` with the same data directory. Use `intloom result RUN_ID` for a single read.

For a Loom with several operations, list them with `intloom loom info NAME` and choose one with `intloom run NAME --entry ID`. Scripts must specify the entry when there are several. The terminal workspace keeps separate input drafts for each entry.

Use `intloom loom install NAME` to install a trusted standalone Loom, or add `--from-global` to import an existing npm installation. `intloom loom versions` shows installed versions and defaults. `intloom run NAME@VERSION` leaves the default unchanged. Review the author's data migration instructions before `intloom loom upgrade NAME`.

After updating the CLI, inspect `intloom kernel upgrade --plan`. Use `intloom kernel upgrade --wait` to let active work finish. A running 0.6.x Kernel cannot pause Workflows. Confirming termination cancels all active tasks.

The launcher includes `@intloom/cli`. Both packages expose the `intloom` command. If you installed `@intloom/cli` globally with npm, let active Runs finish, stop the Kernel, then run `npm uninstall -g @intloom/cli` before installing `intloom`. Keep project-local development dependencies.
