# intloom

Requires Node.js 26.4.0 or later on macOS or Linux. Install with `npm install -g intloom` or `bun add -g intloom`. Keep npm available for Loom installations. Run `intloom` for the terminal workspace or `intloom --help` for commands. Use `--json` in scripts.

If you tried `npx intloom run @intloom/hello-loom`, keep the Run ID from the submission receipt. After installation, use `intloom state RUN_ID` and `intloom result RUN_ID` with the same data directory. To update a trusted, globally installed standalone Loom, use `intloom loom upgrade NAME` if listed by `intloom help loom`.

The launcher includes `@intloom/cli`. Both packages expose the `intloom` command. If you installed `@intloom/cli` globally with npm, let active Runs finish, stop the Kernel, then run `npm uninstall -g @intloom/cli` before installing `intloom`. Keep project-local development dependencies.
