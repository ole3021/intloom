# intloom

Requires Node.js 26.4.0 or later on macOS or Linux. Check `type -a int intloom` for existing commands or aliases before installing. Use a separate installation prefix if a name is taken. Install with `npm install -g intloom` or `bun add -g intloom`. Keep npm available for Loom installations. Run `intloom` for the terminal workspace or `intloom --help` for commands. Use `--json` in scripts.

The shortcut `int` runs the same CLI as `intloom`, with the same configuration, Kernel, history and data directory. For example, `int runs` lists the same Runs as `intloom runs`. Use `intloom` in scripts and `npx intloom` for one-off commands. The npm package named `int` is unrelated.

If you tried `npx intloom run @intloom/hello-loom`, keep the Run ID from the submission receipt. After installation, use `intloom state RUN_ID` and `intloom wait RUN_ID` with the same data directory. Use `intloom result RUN_ID` for a single read.

For a Loom with several operations, list them with `intloom loom info NAME` and choose one with `intloom run NAME --entry ID`. Scripts must specify the entry when there are several. The terminal workspace keeps separate input drafts for each entry.

Use `intloom loom install NAME` to install a trusted standalone Loom, or add `--from-global` to import an existing npm installation. `intloom loom versions` shows installed versions and defaults. `intloom run NAME@VERSION` leaves the default unchanged. Review the author's data migration instructions before `intloom loom upgrade NAME`.

For 0.8, finish older Runs with the original CLI, stop that service and back up its entire data directory. Use a new `--data-dir DIR` for 0.8 and configure the required models again. Keep the old directory for access through the matching version. Kernel rejects incompatible services and databases. There is no automatic import of prior Runs, settings or Stores.

The launcher includes `@intloom/cli`. Both packages expose the `intloom` command. If you installed `@intloom/cli` globally with npm, let active Runs finish, stop the Kernel, then run `npm uninstall -g @intloom/cli` before installing `intloom`. Keep project-local development dependencies.
