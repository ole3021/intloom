# Intloom CLI

Use Node.js **26.4.0 or later** on macOS or Linux. Run `intloom` for the workspace or use commands in a script.

**Use trusted Looms and dependencies.** Checking and building load author code. A running Loom can access files and run commands with your account's permissions. The permission summary describes intended use. Kernel provides no sandbox or per-operation approval prompt.

Install `intloom` globally with `npm install -g intloom` or `bun add -g intloom`. Keep npm available for Looms. Try `npx intloom run @intloom/hello-loom` for a greeting in your terminal. Use `intloom runs` in the same data directory to find the Run later.

The global `intloom` package also provides `int`. Both commands use the same configuration, Kernel, history and data directory. Check `type -a int intloom` for existing programs or aliases before installing. Use `intloom` in scripts and `npx intloom` for one-off commands. The npm package named `int` is unrelated.

`@intloom/cli` implements the CLI and provides only `intloom` for project development. Installing both packages globally in the same prefix can cause `EEXIST`. To switch from a separate global npm installation of `@intloom/cli`, let active Runs finish, stop the Kernel and use `npm uninstall -g @intloom/cli` before installing `intloom`. Keep project-local dependencies.

## Terminal workspace

```sh
intloom
intloom ./my-loom/dist
intloom ./my-project
intloom --data-dir ./local-data
intloom RUN_ID
```

Start in **Runs**. Press Space while browsing to find Runs, questions, receipts, installed Looms, saved drafts and commands. Press `n` to browse **Looms**, Tab for details and Enter to prepare a Run. If **Run Setup** opens an editor, type immediately. Otherwise select a field with the arrow keys and press Enter. Enter moves to the next required field or adds a line in multiline text. Esc shows the fields and **Run options**. Press Tab to check your input, then Enter on **Start Run** to submit. A confirmed submission opens its Run. Search can include accepted answers and result excerpts, which may be private.

### Set up models on the first Run

Open a Loom and fill in its Run Setup form. When a required model is missing, press `m` or focus **Configure models** with Tab and press Enter. A connection that needs authorization can be repaired in the same flow. A Loom that needs no model skips this step.

1. Choose a connection or a template. Leave the name and connection ID blank to accept the defaults. Check the destination and press `y` to save and continue. ChatGPT sign-in opens your system browser and syncs the selected account. For an API key, enter the key only at the provider's hidden prompt. The built-in model list does not verify account access. For a compatible service, enter the API root and first model ID. Choose **No authentication** explicitly for a local service that accepts it.
2. Search with `/` and press Enter on an enabled model. Check the connection when different accounts offer the same model. Choosing a model leaves the enabled list unchanged.
3. Press Enter to toggle purposes. Only missing selections are checked initially. For example, Meeting Notes can use one model for Default and Reasoning. Leave both checked and press `s` to save them together with automatic effort. To use two different models, uncheck one purpose, save the first and choose the second. Each purpose remains independently editable.
4. The save target starts at the standalone Loom or its project. Select the scope row and press Enter to switch to Global. Project changes affect all Looms in that project and write connection identifiers to `intloom.json`. Review project writes and replacements, including overrides of inherited selections, and confirm with `y`.
5. Review the original draft when Setup returns. Tab to Start and press Enter to submit. Setting up models never starts a Run.

Press Esc to go back. An already saved connection, completed authorization or applied batch is retained. Reopen the guide to finish the remaining steps. If account sync fails, retry the sync. If all models are disabled, choose which to enable. The provider controls the terminal during authorization. Unsaved Run inputs and effort adjustments last for this workspace session.

In **Settings**, select the first connection prompt or press `g` on the models tab to apply one model to several purposes. Global setup initially selects only an unset Default. On the **Connections** tab, select **New connection** for guided setup, or press `g` on a connection to use it. Use `n` for the separate connection editor.

### Edit individual settings

Press `m` while browsing Runs, Looms or Run Setup to edit the selection for future Runs. **Model purposes** shows the model, connection and source for Default, Reasoning and Coding. An asterisk marks a required purpose. Move the cursor to compare the global selection, the local override and the effective choice. The details include the steps that use the purpose, when available. Press `.` for full details and shortcuts.

| Action | Keys and effect |
| --- | --- |
| Switch a model or account | Press Enter on a purpose. The current choice comes first, followed by other connections with the same model ID, then other models on the current connection. Press Enter on a candidate, review the account, scope and effort, then press `y`. Enter at confirmation cancels. Selecting the current choice makes no change. |
| Find a model | Press `/` and type words such as `work gpt`. Each word can match a different part of the connection, template or model name or ID. Press Enter to finish searching. Use `c` to restrict the results to one connection. Esc clears the search, then the connection filter, then returns. |
| Change scope | Use `v` to switch between Global and the current project or standalone Loom. A project shares its settings across its project-only Looms. Standalone Looms inherit directly from Global, even when their working directory is a project. Changing Global leaves an explicit local override in effect. |
| Restore inheritance | Press `r` on an override to preview the selection that will take over. Press `y` to remove the override. At Global this clears the purpose. Missing or broken references require attention and never silently switch accounts. |
| Set effort | Press `e` on a purpose or during single-model review. Saving effort on an inherited choice pins the entire connection and model locally. Replacing a model or account starts with automatic effort. Choose a supported level or the service default explicitly if needed. |
| Use one model for several purposes | Press `g`, choose a model, toggle purposes with Enter and press `s`. Review replacements and project changes with `y`. A purpose already using that connection and model keeps its effort. |

For example, in Meeting Notes you can keep Default inherited for drafting and override only Reasoning for analysis and review. To follow later global changes again, restore inheritance. Even an override identical to the global value stays fixed until removed. Esc returns to the draft without starting a Run.

Open **Settings** from Space for global choices. With a project open, `v` also offers that project. Tab switches to **Connections**. Connections are shared across scopes in the data directory. Use `/` to find one, Enter for details and actions, `a` to authorize, `n` to add one manually and `x` to remove one. Use `u` to reread local configuration. Refreshing an account catalog is a separate action for the selected connection. A stale list is read-only. Repair the original connection or explicitly choose another one.

On a connection, press `m` to edit its enabled models. Use `/` to search and `f` to cycle through all, enabled and referenced models. Enter toggles a model, `n` adds an ID when permitted and `s` saves. Filtering preserves hidden selections. Switching from following a catalog to an explicit list stops automatically enabling new models. Review the affected references before disabling a model, changing a connection target, signing out or removing a connection. The review covers Global and the current context only. These actions leave purpose bindings in place. Press `g` on a connection to assign one of its enabled models.

In Run Setup, press `f` or open the reasoning effort row to adjust only the current draft. Choose one level for all Agents or adjust individual steps. Clear a step to restore the Run choice. Clear all adjustments to return to your settings. For an eligible continuation, press `r`, then `f` to review or change the pending choices and `y` to confirm.

A single target opens a Run, build, installed package or project without installing or running it. Commands take precedence. Use `./runs` for a directory named `runs` or `intloom open TARGET` for an explicit target. Press Esc to go back. Ctrl-C closes the workspace and leaves the service and Runs running. Unsubmitted drafts last only for this workspace session.

If a Loom offers several operations, the workspace highlights the default when the author has chosen one. Use the arrow keys to change the selection and Enter to confirm. Each operation keeps a separate draft. From a Run's details, press `n` to prepare a new Run with the same operation, input, supported attachments and any explicitly requested working directory. The workspace checks the build and installed dependencies against the original Run before filling in the draft. If either changed, review the selection in **Looms**. Starting a new Run requires confirmation.

From the standalone list press `v` for version management. From Run details press `p` to pause a Workflow, `r` to resume or `b` to permanently give up continuation of a failed Workflow. Review the prompt and confirm with `y`. In Runs press `i` to inspect any unreadable records.

The full workspace runs in a separate Node process with experimental FFI for OpenTUI. It needs a usable terminal on all three standard streams. Without a terminal, a bare invocation prints help. A Run ID follows that Run until it needs an answer or continuation, is interrupted or has a result. Use `state` and `result` for one-shot reads. The command path does not initialize the renderer. If a workspace launch reports a missing platform library, reinstall with optional dependencies enabled.

English is the default. The CLI selects Simplified Chinese for the system time zones `Asia/Shanghai` and `Asia/Urumqi`. Set `INTLOOM_CLI_LANG=en`, `zh-CN` or `auto` for one invocation. This affects interface text. Command names, option values, JSON keys, timestamps in receipts and content from Looms retain their original meaning.

## Use a project

Run `intloom project init` in an existing directory. Only the selected root is checked. Use `--project DIR` to choose another directory. A project can start empty and needs no `package.json`.

```sh
intloom project add '@example/project-loom@^1'
intloom project list
intloom project status
intloom loom info @example/project-loom --project .
intloom run --package @example/project-loom --project .
intloom project remove @example/project-loom
```

For an npm source, `add` uses `npm install -g --ignore-scripts` when the package is missing locally and globally. Install project-local dependencies yourself. Review existing paths before using `--confirm`. `remove` leaves files and packages in place. See [project configuration](../../docs/reference/intloom-json.md) for installation priority, project providers, `.env` and model inheritance.

From the source directory of a project-only Loom, inspect the build with `intloom loom info ./dist`. Bind it with `intloom project add ./dist --project ../playground` after initializing the Intloom project. The CLI saves a relative `file:` path in `intloom.json`. New Runs use the current build. A missing or damaged build blocks the Run. `project add NAME` rechecks the source; `project add NAME@RANGE` switches to npm. The real project root and package name identify the shared Store across entries and sources.

`project status --json` reports each Loom's `readiness` as `ready`, `partial` or `unavailable`. It exits `0` only when all enabled Looms are ready. A partial or unavailable Loom has `ready: false` and causes exit `1`. Check each operation's `ready`, `missingPurposes` and `effortPlan` in `info.entries`. When present, `info.defaultEntry` identifies the default operation. For example, a default search operation can still work when the review operation needs a model. To preview `--effort` or `--step-effort`, use `loom info NAME --project DIR --entry ID` after enabling the build. The static preview of a project-only build rejects these flags.

## Check and build

`intloom loom init [DIR]` creates a minimal Code entry. Replace the placeholder in `main.ts` before running it; the placeholder builds but reports that the Loom is unimplemented. Add `--usage project` for a project-only Loom.

The default is `--usage standalone`. With `--json`, `loom init`, `loom inspect` and `loom build` report the source directory in `sourceDir`.

```sh
intloom loom init ./my-greeting --name @example/my-greeting
cd my-greeting
npm install
# Implement main.ts before running.
intloom loom build
intloom run ./dist --input '{"prompt":"Ada"}'
```

New packages are private, use `--name` or the directory name and declare `^0.9.1` for the SDK. An existing compatible `package.json` supplies the name and must declare a version or range that includes the CLI's SDK. The CLI preserves existing files, including the README. An incompatible package or an existing `loom.yaml`, `loom.json` or `main.ts` stops initialization. `loom init` leaves dependency installation to you and keeps Kernel idle. Its JSON receipt includes the package name in `result.name`. See [independent package verification](../../skills/loom-develop/references/verification.md#verify-an-independent-installation) to test a packed build.

```sh
intloom loom inspect ./my-loom --entry main --json
intloom loom build ./my-loom
intloom run --source ./my-loom --json
```

The directory defaults to the current working directory. Relative paths are resolved from where you invoke the command. Quote paths containing spaces. Use `--` before a directory beginning with `-`, for example `intloom loom build --json -- '-my-loom'`.

[`intloom loom inspect [DIR] [--entry ID] [--json]`](../../docs/cli/dev/inspect.md) checks the whole source package and previews every entry or just the selected one. It leaves `dist/` in place and creates no Run. Read `result.entries` in JSON for schemas, nested steps, routes, models and tools. Inspection imports local modules, so use trusted projects only.

`intloom loom build` checks declarations, TypeScript, dependencies, components and resources before replacing `dist/`. Failed preparation leaves previous output in place.

`intloom run --source DIR` builds the source and waits for completion or a request for attention. A failed build stops submission even if `dist/` exists. For `usage: project`, pass `--project ROOT` and first bind the same `dist/` with `project add`. Running never initializes a project or changes its binding. Use `intloom runs --project ROOT` to filter by the real project directory.

## Run a Loom

Run a Loom and read the outcome in the same terminal. During a foreground Run, the CLI shows progress and asks for answers as needed. Pressing `Ctrl+C` stops waiting. The Run can continue and incur charges. Use `intloom wait RUN_ID` to follow it or `intloom cancel RUN_ID` to request cancellation.

```sh
intloom run ./my-greeting/dist --prompt Ada
```

For scripts, `run --json` returns one object when the Run ends or needs attention. Inspect `result.reason` and `result.outcome`. With `--json`, redirected streams or `--input-file -`, a pending question returns exit code 3. In scripts, supply an explicit answer appropriate to the question, such as `intloom answer QUESTION_ID --yes --json` for a confirmation. Then follow the same Run.

When upgrading from 0.8, remove `--wait` from `run`. To return on acceptance, add `--detach`. This example uses jq to read the receipt and wait for up to 60 seconds.

```sh
receipt=$(intloom run ./my-greeting/dist --prompt Ada --detach --json) || exit $?
run_id=$(printf '%s\n' "$receipt" | jq -er '.runId') || exit $?
intloom state "$run_id" --json
intloom wait "$run_id" --timeout 60 --json
```

For positional targets, `run` checks for a matching local path before interpreting the target as a package name or `NAME@VERSION`. Use `./name` to select a local build explicitly. Use `--package NAME` to select an existing installation even when the same path exists locally.

For example, if there is no `./@intloom/hello-loom` path, this command runs the standalone npm package:

```sh
intloom run @intloom/hello-loom --input '{"nickname":"Ada"}'
```

A bare package name uses the managed default. Without one, Kernel imports a complete global installation if present, otherwise it installs from npm using npm's configured tag. It verifies the package and dependencies under `packages/` in the data directory. An exact version can install alongside other versions and leaves the default unchanged. A broken installation or a load error stops the request before a Run starts.

```sh
intloom loom install @intloom/hello-loom
intloom loom versions @intloom/hello-loom
intloom loom use @intloom/hello-loom@0.8.0
intloom loom upgrade @intloom/hello-loom --json
```

The first explicit `loom install NAME[@VERSION]` sets a default. Add `--from-global` to copy an existing npm installation with its dependencies and preserve its data and settings. `loom use NAME@VERSION` selects an installed version. `loom upgrade NAME` checks npm's `latest` tag and selects a newer release or replaces an incompatible legacy selection. Read `result.previousVersion`, `result.version` and `result.status` (`upgraded` or `current`). `loom remove NAME@VERSION` leaves data and pinned builds available to existing Runs.

Managed versions share settings and a Store. Review the source before changing defaults: npm installation scripts are disabled, but selection can run the author's data migrations. Check `result.store` in `loom info TARGET --json`. For `migration-required`, use `loom use NAME@VERSION` for a managed version or `loom migrate TARGET` for other sources. Failed migrations leave the previous data and default active. An `incompatible` version cannot use the migrated data. Check the [migration requirements](../../docs/cli/commands/loom.md#migrate) before switching.

To select **only an existing installation**, including a project-only Loom:

```sh
intloom run --package @example/welcome-loom --input '{"nickname":"Ada"}'
intloom run --package @example/project-loom --project ./my-project --input-file input.json
```

The package form uses Kernel's [discovery and project dependency rules](../../skills/loom-develop/references/runtime.md#package-discovery-and-dependencies). The service discovers global packages using `npm root -g` at startup. A project can still use its own installation when there is no global directory. To select a different global root, start that directory's Kernel with `kernel start --global-modules-dir DIR`.

| Option | Meaning |
| --- | --- |
| `--package NAME` | Select an installed package. Use `--package NAME@VERSION` for an exact standalone version |
| `--source DIR` | Build the Loom source project and submit the new build on success |
| `--project DIR` | Select an Intloom project for `--package` or the matching `--source` build |
| `--entry ID` | Select an operation by ID, overriding any default for this Run |
| `--global-modules-dir DIR` | For npm packages only. Must match the global directory if the service is running |
| `--input JSON` | Supply a JSON value, preserving its type |
| `--input-file FILE` | Read JSON from a UTF-8 file. `-` reads stdin |
| `--work-dir DIR` | Select a standalone Loom's business working directory. Cannot be combined with `--project` |
| `--data-dir DIR` | Select the Kernel data directory. The default is `~/.intloom` |
| `--effort LEVEL` | Set reasoning effort for every Agent in this Run |
| `--step-effort STEP=LEVEL` | Override one static Agent path, e.g. `documents.review.check=high` for every iteration. Repeat for different paths |
| `--env NAME` | Pass a named host environment variable to Code. Repeat for multiple variables |
| `--request-id UUID` | Supply a unique submission ID. The CLI generates one by default |
| `--json` | Wait without prompting. Read `runId` and `requestId` at the top level, `result.outcome.entryId` when finished, and `result.entryId` when waiting for an answer |
| `--detach` | Return on acceptance. With `--json`, the receipt contains `command`, `runId`, `requestId` and `entryId` (`main` for a single `entry`) |

Use `loom list` and `loom info TARGET` for discovery. Both `loom info` and `loom inspect` show all operations and mark the author's default, if any, as **[Default]**. With `--json`, look for `result.defaultEntry`. Inspect one operation with `loom info TARGET --entry ID --inputs`.

Without `--entry ID`, `run` selects the sole operation or the author's default. If several operations have no default, choose one in a terminal or pass `--entry ID` in scripts, pipes and `--json` mode. A missing required selection or an unknown ID lists available IDs and exits with code `2` before creating a Run. If the selected operation needs different input or a model, the CLI reports the problem and never switches operations.

Choose one of `--input`, `--input-file` or shorthand fields (`--prompt TEXT`, `--field KEY=VALUE`, `--file PATH`, `--folder PATH`). Only `run` and `answer` can ask for missing simple values in a terminal. With no supplied input a noninteractive run submits `{}`, which a Loom may reject.

Use whole JSON for complex inputs. JSON strings, numbers, arrays and other JSON values are passed without wrapping them in a `prompt` object. Files and stdin must contain valid UTF-8. The CLI rejects invalid encoding or malformed JSON before opening the Kernel data directory. Valid JSON may still fail the Loom's input schema. Relative CLI paths resolve against the caller's working directory. Paths inside a JSON business input follow that Loom's contract. The CLI does not rewrite them.

For Code and Workflow entries, Kernel checks and records paths from `--attach-file PATH` and `--attach-dir PATH` separately. The SDK exposes no attachment list in the execution context. To pass paths to the Loom, use `--file` for `files`, `--folder` for `folders` or the Loom's own input fields. Agent entries reject attachments.

Before accepting a Run or resuming it, Kernel checks every model purpose on the selected entry, including conditional branches and loop Steps. A Code-only entry needs no model. Missing purposes are reported together.

If a standalone Loom's saved working directory moves, use `--work-dir DIR` to override it for one Run. To repair the saved path, read `config show --loom TARGET --json`, update `workDir` in its `result` object and pass that whole object to `config set --loom TARGET --input-file FILE`. Without an override, an unavailable saved directory blocks the Run.

Code workers receive Kernel's baseline environment and any variables explicitly selected with `--env`. For example, `--env SERVICE_API_KEY` passes the invoking shell's value to this Run. If that command starts Kernel, the selected names are omitted from the new service's environment. A missing variable or a `NAME=value` argument is an input error. The diagnostic does not print the supplied value. Keep model provider credentials out of `--env`.

For Looms using public web research, supply `TAVILY_API_KEY` to `intloom kernel start` in its environment. Both search and page reading use this key. If the service is already running, check `intloom runs --active` and use `intloom kernel restart` when it is idle. Keep the key out of `--env` and Loom inputs. Enabling it lets trusted Looms send queries and public page URLs to Tavily and may incur charges. Without a key the built-in service reports `not_configured` for those calls.

The workspace can show a Loom's field labels, examples of what to type, choice labels and path pickers. Inspect the actual keys with `intloom loom info TARGET --inputs`. Use `--field source=notes.txt` for a single path named `source`. `--file` and `--folder` supply the `files` and `folders` arrays. For a different array key, use the workspace or whole JSON. Meeting Notes accepts exactly one file. Selecting a path in a business field leaves attachments and access permissions unchanged.

For an input with several alternatives, supply the distinguishing string value, for example `--field mode=count --field value=17`. The CLI uses literal and enum values to select the matching field types before converting `17`. If the alternatives still imply different types, use complete JSON. A terminal can prompt for remaining required fields even when you supplied paths. Both interfaces reject JSON numbers that overflow to infinity.

## Connect a provider

Choose a template with `provider catalog`. Each connection has a stable ID and a separate display name. Commands use `INSTANCE` for the connection ID, and model references store it in `instance`. Omit `--id` for an automatically generated ID. Reuse a template to add another account.

```sh
intloom provider catalog
intloom provider catalog openai_api_key
intloom provider add openai_api_key --id work --name Work
intloom provider login openai_api_key work
intloom provider add openai_api_key --id home --name Personal --model gpt-5.4
intloom provider list
intloom provider show openai_api_key work
intloom provider models openai_api_key work
```

Check the destination before authorizing. The provider process handles hidden key entry or browser sign-in and stores credentials in the system credential store. For automation, pipe a key from a trusted secret manager directly to `intloom provider login TYPE INSTANCE --stdin --json`. API keys never belong in command arguments or JSON files. Browser sign-in requires a terminal. Use `provider logout TYPE INSTANCE` to clear local authorization before `provider remove TYPE INSTANCE`. Removal by itself deletes the connection settings and leaves saved credentials and model references in place.

For a subscription, log in from a terminal with the system browser. A successful login requests the account catalog once. If loading fails, the login still succeeds. Retry just the catalog request with `--refresh`. To use a different account, create a separate connection. Signing back into an existing connection checks the original account identity.

```sh
intloom provider add openai_subscription --id personal
intloom provider login openai_subscription personal
intloom provider models openai_subscription personal
intloom provider models openai_subscription personal --refresh --json
```

`provider list`, `show` and `models` identify the catalog source. An account catalog uses a per-connection cache for the current Kernel session. Use **Refresh account models** in the workspace or `--refresh` on `provider show` or `provider models` to request the latest list. An explicit refresh that fails exits 1 and keeps the catalog status in the result. With `--json`, check `result.catalogSource`, `result.catalogStatus` and the optional `result.catalogError`.

| Account catalog status | Meaning |
| --- | --- |
| `not_loaded` | No account list loaded in this session |
| `synced` | Account list loaded successfully, including an empty list |
| `stale` | Refresh failed. The last successful list is still available |
| `error` | Loading failed and no cached list is available |

For an OpenAI subscription, `provider models` shows the available reasoning levels and context window when known. **Catalog default** is the level listed for the model. **Service default** omits the effort field, so the service may use another level. Choose an explicit level if a particular Run requires it.

A shared catalog describes models known to Kernel and does not confirm account access. For a private gateway, enter the API root and exact model IDs. Choose `--auth-method none` only for a service that accepts anonymous requests.

```sh
intloom provider add openai_compatible --id local --base-url http://127.0.0.1:8080/v1 --auth-method none --model team/chat
intloom provider update openai_compatible local --name Lab --model team/chat --model team/review
intloom provider update openai_api_key home --all-models
```

Editing individual fields preserves other settings. Repeating `--model` replaces the enabled list. `--no-models` disables all models. `--all-models` removes the explicit list and follows the template. Model edits become hints on shared and account catalogs. Manual connections have no catalog, so this clears their list and metadata. For advanced metadata, `provider add TYPE --input-file FILE` or `provider update TYPE INSTANCE --input-file FILE` accepts the complete settings for **one** connection. Use `-` for stdin. `provider show TYPE INSTANCE --json` returns that object under `result.config`. The editable file in the data directory is `providers.json`.

## Choose models by purpose

Use `config model PURPOSE TYPE INSTANCE MODEL` to save one selection. Choose `default` for general work, `reasoning` for analysis or `coding` for programming. Omitting `--effort` or choosing `@author` saves automatic effort. Choose a level to fix it or `@service` to always omit the parameter. Use `config inherit PURPOSE` to clear just the selected override.

```sh
intloom config model default openai_api_key work gpt-5.4
intloom config model reasoning openai_api_key work gpt-5.4 --effort high --project ./my-project
intloom config model coding openai_compatible local team/chat --project ./my-project
intloom config model default openai_compatible local team/chat --loom ./my-loom/dist
intloom config show --effective --loom ./my-loom/dist
intloom config inherit default --loom ./my-loom/dist
```

### Adjust reasoning effort for one Run

Use `loom info` to preview the same choices you can pass to `run`. For example, after building Meeting Notes and configuring its default and reasoning models, try the following commands from the repository root.

```sh
intloom loom info ./examples/meeting-notes/dist --effort low --step-effort recheck=high
intloom run ./examples/meeting-notes/dist --prompt "Alex will ship on Friday." --effort low --step-effort recheck=high
intloom run ./examples/meeting-notes/dist --input-file meeting.json --effort '@author'
```

The first two commands choose low effort except for the final recheck, which requests high if the Workflow reaches it. The third uses author suggestions throughout. For this example, `meeting.json` can contain `{"prompt":"Alex will ship on Friday."}`.

Kernel checks every possible Agent position in the selected entry, including conditional steps. A step choice wins over the Run choice, then the saved model setting, the developer's step suggestion, the Agent suggestion and finally the service default. Changing effort keeps the selected model and account.

| Choice | Effect |
| --- | --- |
| A model level such as `high` | Request that exact value. A known incompatibility blocks submission. An unverified level may fail at the provider |
| `@author` | Skip lower-priority user settings and use the step or Agent suggestion if supported. Otherwise omit the parameter |
| `@service` | Omit the parameter even if the author suggested a level. A saved selection stores `options.reasoningEffort` as `null` |
| `none` | Send the literal value `none` to a model that supports it |

For a local preview use `loom info TARGET --json` and inspect `result.effortPlan`. Each entry includes the model purpose, effective value and source, and any warning or issue. A missing effective value without an issue means the parameter will be omitted. Kernel rechecks account visibility on submission. The `--inputs` view excludes model information and cannot be combined with effort flags. Code-only Looms do not accept these options.

Temporary choices leave saved settings unchanged. Changing settings while an Agent is running does not change the current attempt. `resume RUN_ID` keeps temporary choices and checks model access. A paused Workflow retains its original model references. Pass `--clear-effort` to drop all temporary choices or supply new effort flags to replace the entire set. Previous committed steps retain their recorded requests. Use `history RUN_ID --json` to inspect `effort` on each new `agent-receipt`. The requested level does not measure actual compute or cost.


`config show` reads saved global settings. Choose `--project DIR` or `--loom TARGET` to read or edit one scope. The corresponding files are `settings.json` in the data directory, `intloom.json` in the project and `looms/<key>/settings.json` in the data directory for a standalone Loom. Each keeps model selections under `models`. See [Kernel settings](../../packages/kernel/README.md#settings-and-directories) for inheritance and working-directory rules.

`config set` replaces all settings in the selected scope using the **flat** JSON shape returned by `config show --json` under `result`. An empty object `{}` clears that scope. This example replaces the settings of one standalone build.

```sh
printf '%s\n' '{"default":{"type":"openai_api_key","instance":"work","model":"gpt-5.4"}}' |
  intloom config set --loom ./my-loom/dist --input-file -
```

Use `config show --effective` for model selections, their sources and any unresolved references. Add `--project DIR` for that project's view. To inspect a particular build or installed package, use `--loom TARGET`. For a Loom enabled in a project, add `--project DIR`. The selected Loom's report also includes its actual binding, required and missing model purposes, and the working-directory choice (`project`, `request`, saved `loom`, per-`run`, or `required`). `--work-dir DIR` previews a one-time standalone directory. These reads do not install a package or create a Run.

Without `--project DIR`, both `loom info` and `config` with `--loom TARGET` check for a local path first. Use `config show --effective --loom TARGET --json` to check `result.loom.source`: `managed`, `npm-global` or `local-build`.

## Recover a submission receipt

For automation, save a fresh UUID before each submission and pass it to `run`. This lets you check acceptance even if the client exits before displaying a reply.

```sh
request_id=$(node -p 'crypto.randomUUID()')
intloom run ./my-greeting/dist --request-id "$request_id" --prompt Ada --json
intloom receipt "$request_id" --json
```

Use the same Kernel data directory for both commands. A found receipt returns `result.status` set to `"found"` with `result.requestId` and `result.runId`. A missing receipt returns `"not-found"` and exit 1. The original submission may still be in progress. Check again before deciding whether to submit another task.

If the connection breaks during submission, `run --json` includes the request ID and a lookup command in `error.info`. The CLI never automatically repeats the submission. Reusing an accepted ID produces a conflict with the existing Run reference in `error.details`. Give each new business task a fresh ID.

## Find a Run and answer a question

`intloom runs` lists Runs newest first. Text defaults to 10 entries and JSON to 100. Use `--limit N` and `--cursor CURSOR` with the same filters. `--active` selects Runs scheduled by this service. Filter with `--loom`, `--entry ID`, `--phase` or `--status`. `runs --entry main` selects Runs for the `main` entry. `history --entry HISTORY_ID` selects a recorded event.

`intloom wait RUN_ID [--timeout SECONDS] --json` returns the same Outcome as `result` when ready, plus `result.reason`. Check for `completed`, `failed`, `cancelled` or `not-found`. The waiter also returns on `question`, `paused`, `interrupted` or `timeout`. Use 1–2147483 whole seconds or omit the timeout. A timeout or `Ctrl+C` leaves the Run intact. New outcomes identify the operation and build with `entryId`, `entryKind` and `buildId`. Check `failedStep` when present.

`intloom state RUN_ID --questions --json` gives pending and deferred questions under `result.snapshot.state.questions`. To answer a specific question, use `intloom answer QUESTION_ID` in a terminal or supply `--yes`, `--no`, `--text TEXT`, `--text-file FILE`, `--choice VALUE`, `--custom TEXT`, `--skip` or `--defer` as the question permits. Repeat choices for multiple selections. Use either flags or the positional form.

`intloom answer QUESTION_ID ANSWER` needs only the question ID from `state`. For confirmation use `/true` or `/false`. For a single choice use its stable value, and for multiple choices a JSON array such as `'["rail","walk"]'`. A leading `//` escapes a literal slash. Use `/skip`, `/defer` or `/custom 'your text'` where the question allows it. A deferred or invalid submission keeps the same question ID. Once an answer has been accepted it cannot be replaced. A question in a finished Loom's business output has no such ID.

An `accepted` response means the validated answer is saved. If `result.resumeRequired` is true, use `intloom resume RUN_ID`, without answering again. A dedicated Workflow question can wait across Kernel restarts without a worker. Questions inside Code or Agent calls use the live invocation.

`intloom pause RUN_ID` stops a Workflow attempt. The `pausing` and `paused` phases remain `open`. Use `intloom runs --status open` to include paused and waiting Workflows. Check `result.issues` for unreadable records. Resuming keeps the Run ID, pinned build, actual input, committed results and accepted answers. Failed calls start new attempts. A successful recorded call can be reused if its output mapping or routing failed. Verify any file writes, Store changes, model charges or external requests before retrying.

`intloom cancel RUN_ID` requests cancellation, which takes priority over a pause. After a crash the new service checks the old worker and managed command groups. Until it can confirm that they stopped, `result` stays `not-ready`. A failed Workflow can require explicit continuation. `intloom abandon RUN_ID --confirm` permanently gives up that option and keeps the recorded result.

`history RUN_ID` shows key events. Add `--json` for the ordered summaries. Choose one of `--failures`, `--entry HISTORY_ID` or `--execution EXECUTION_ID`. The latter two read `result.entry.data` or `result.execution`. A component can succeed even if its enclosing step fails later. Explicit details may contain inputs and answers. `resume RUN_ID --env NAME` supplies fresh values to an eligible continuation, which returns `result.runId`. An uncommitted step can repeat external effects.

**Agent receipts.** History shows the requested reasoning effort, the level reported by the service and reasoning tokens. For example, a draft can request the service default and receive `medium`. The service can omit either observation. A zero is a reported count. A missing value can also mean that tool rounds supplied incomplete counts or different levels. `state RUN_ID` shows the known reasoning subtotal and how many Agent executions reported it. Reasoning tokens are already included in output tokens.

In the workspace, press `h` for History or `l` for events. Press `/` and filter by model or step. Select an Agent receipt and press Enter for details or `e` for the execution. Press `c` to see token totals and reporting coverage. With `history RUN_ID --json`, check the optional `effort.requested`, `effort.reported` and `usage.reasoningTokens` fields on each `agent-receipt`.

`result RUN_ID` reads the latest outcome. Use one of `--value`, `--files` or `--outputs` to narrow the receipt. A business location is a hint. A file receipt records a write. Check current availability with `result RUN_ID --locate ABSOLUTE_PATH`. The workspace checks a recorded file again with Kernel before sending it to macOS `open` or Linux `xdg-open`. Moving a file does not rewrite the original receipt.

`completed` can include an explanation without a file. For Meeting Notes, read `result.outcome.value.summary` for the decision and `result.outcome.files` for confirmed writes. If `result.outcome.value.data` is present, scripts can also read its `delivered` and `reason` fields.

## Manage the local Kernel

Run, query and settings commands acquire the same persistent service for their `--data-dir`. `kernel status` only probes. `kernel start` starts or reuses the service. The service stays running when clients exit. With active Runs or submissions in progress, `kernel stop` and `kernel restart` return `confirmation-required` and exit 1. Check `runs --active` first. Use `--force` only to agree to cancel **all active Runs of that instance**. The workspace shows the affected Runs for confirmation. Forced shutdown can reject a submission before acceptance. A normal stop waits for cleanup. Service operations, Run requests and events use the same loopback HTTP port, without a token or login.

Restarting a running service keeps its global npm modules directory. Use `kernel restart --global-modules-dir DIR` to switch directories. With no running service, `kernel restart` follows the same discovery rules as `kernel start`.

For installation permission errors, check write access to the data directory and npm cache. For missing global imports, compare `result.globalModulesDir` in `intloom kernel status --json` with `npm root -g`. Changing the global root leaves managed installations and their data in place.

The workspace reuses its current connection for status refreshes and discovers the service again after disconnection. A new command checks the local service endpoint. If the endpoint is unavailable, the client checks the directory's scheduling record. A busy lookup can be interrupted with Ctrl-C. If it times out, `--json` reports `error.details.stage` as `discovery` and `error.details.sqliteCode` as `SQLITE_BUSY`, with `waitedMs` and `attempts`. Other SQLite busy errors identify `startup`, `operation` or `store` in the error details. Check `kernel status` and the relevant Run before trying again. The CLI never automatically resends a submission with a lost receipt.

CLI 0.9.2 uses Kernel 0.9.2 and can reuse the data directory from CLI 0.8.4. When upgrading from a pre-0.8 Kernel, finish older Runs with the original CLI, stop that service and back up its entire data directory. Use a new `--data-dir DIR` and configure the required models again. Keep the old directory for access through the matching version. Kernel rejects incompatible services and databases. There is no automatic import of prior Runs, settings or Stores.

On a service that supports pausing, confirmation stops standalone Code and Agent runs and pauses eligible Workflows. Only Workflows paused by this upgrade are candidates for automatic continuation. Check `result.upgrade` for any still paused. Older clients cannot automatically downgrade a newer Kernel. For a backup, stop the service before copying the entire data directory.

## JSON, help and exit codes

If `loom build` or `run --source` fails to build, check `result.built` and `result.issues` in the JSON receipt. `previousBuild: true` means the last build is still in `dist/`. No Run is submitted. For example:

```json
{"command":"loom build","sourceDir":"/absolute/my-loom","result":{"built":false,"issues":[{"code":"SOURCE_ERROR","file":"loom.yaml","message":"Cannot read loom.yaml (ENOENT).","suggestion":"Check that loom.yaml is a readable file in the source directory."}]}}
```

`result` includes the ordered Compiler issues on failure. An issue's relative `file` is resolved against `sourceDir`. An unexpected command failure instead returns `error: { "code": "CLI_ERROR", "message": "..." }` in place of `result`.

Read `result.outcome` directly from `run --json`. For a background Run or a later check, use `result RUN_ID --json`. Its `result` field is `{ "status": "not-ready" }`, `{ "status": "not-found" }` or `{ "status": "ready", "outcome": … }`. A ready `result.outcome` is the complete [Run Outcome](../../packages/kernel/README.md#reading-history-and-results). `value` can be absent or explicitly `null`. Check `result.outcome.status.reason` for the technical conclusion.

Before an Outcome is available, JSON failures use `{ "command": "run", "error": { "code": "CLI_ERROR", "message": "..." } }`. Invalid UTF-8, malformed JSON and invalid `--env` selections use `INPUT_ERROR` and exit 2. Argument errors have code `USAGE_ERROR`. With `--json`, read a single object from stdout even on failure. The CLI does not prompt in JSON mode. Help and version are always text. Successful text goes to stdout, failure text, progress and prompts to stderr.

| Exit code | Meaning |
| --- | --- |
| `0` | For `run --detach` the request was accepted. For foreground `run`, `wait` or `result` the Run completed. Check the business value and delivered files |
| `1` | Command failure, missing receipt/Run/question, unconfirmed stop, or a failed/cancelled Outcome |
| `2` | Unsupported command, invalid arguments, invalid input encoding or JSON, an invalid environment variable selection or an answer requiring correction |
| `3` | `result` is pending, `run` or `wait` needs attention, or `wait` timed out |
| `130` / `143` | CLI interrupted by SIGINT / SIGTERM |

Use `intloom --help`, `intloom help run`, `intloom loom build --help` or `intloom --version`. Help and version do not load Compiler or Kernel.

## Development and maintenance

From the repository root:

```sh
bun run build:dev
intloom-dev --help
intloom-dev loom build examples/hello-loom
intloom-dev run examples/hello-loom/dist --input '{"nickname":"Ada"}'
```

The development launcher preserves the caller's working directory and uses `~/.intloom-dev` for its service and data. `intloom` and `int` use the same npm launcher, call the matching `@intloom/cli` version and share `~/.intloom`. An explicit `--data-dir` overrides either default. See [development and verification](../../docs/maintainers/development.md).

`src/bin.ts` and `src/route.ts` dispatch into `command/` or `interactive/`. Keep argument parsing, receipts and Clack prompts in `command/`. Keep OpenTUI, navigation and session drafts in `interactive/`. Share field projection, submission, service control and client operations in `operations/`. Add translations under `i18n/<locale>/` and check their keys and message parameters against English. Compiler owns preparation. Kernel owns persistent Run facts and execution.

Package tests cover command parsing, the development launcher and real Kernel runs, including inputs, questions, cancellation and result reporting. Root archive-consumer checks install the launcher and its dependencies independently. Keep those checks distinct from real provider or business-quality verification.
