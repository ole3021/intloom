# Packaging and Distributing a Loom {#distribution}

Deliver a verified build containing the code, declarations, instructions, and resources needed at runtime. It should install without your source directory. Create a local archive to check those conditions.

## Inspect the Actual Archive {#pack}

From the greeting project's root, run:

```sh
intloom dev build
npm pack ./dist --json
```

The second command creates a `.tgz` in the current directory. Read `filename` and `files` from the returned array. With the example name and initial version, the file is `example-my-greeting-0.1.0.tgz`. Packing doesn't upload anything.

Compare the archive with `artifact.files` in `dist/loom.json`, plus `loom.json` itself. Check the README, Skill references, and templates. Source maps embed the corresponding TypeScript source, so inspect them for credentials or private material too.

## Install in an Independent Directory {#consumer}

Create an empty directory outside the development project and workspace. Run the following there, replacing the example path with the actual absolute archive path:

```sh
npm init -y
npm install /absolute/path/example-my-greeting-0.1.0.tgz
node --input-type=module -e "import loom from '@example/my-greeting'; console.log(loom.kind)"
```

The last command prints the `kind` of the default export. Choose the command for the version you packed and run the installed directory:

| Printed value | Command |
| --- | --- |
| `code` for the [starter entry](first-loom.md) | `intloom run ./node_modules/@example/my-greeting --prompt Ada --json` |
| `entry` if you [made the nickname required](entry.md) | `intloom run ./node_modules/@example/my-greeting --field nickname=Ada --json` |

Read [result](../cli/commands/result.md) and check for `Hello, Ada!`. An independent installation can expose dependencies that were available only in your development tree.

If other TypeScript projects consume your types, import the public types from this directory and check them with strict NodeNext settings. For a project-only Loom, enable it in [intloom.json](../reference/intloom-json.md) before running.

## Hand the Package to Users {#share}

Include the package name, exact version, compatible Intloom version, installation method, and user instructions. Explain model requirements, external services, working directories, and potential file writes. If sharing a directory, preserve the entire build and include dependency installation instructions.

Packages created with `dev init` start with `private: true`. The build preserves this setting, which prevents publication. The Intloom CLI has no publish command. Public release requires separate authorization and version and access decisions. For exports and resource constraints, see [Build Artifacts](../reference/artifact.md).
