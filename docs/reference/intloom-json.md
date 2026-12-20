# intloom.json: Project Configuration {#project}

`intloom.json` lives at the root of a project that uses Looms. It enables packages with `usage: project`, constrains versions, and can store project model selections. A standalone Loom source package doesn't need this file.

## File Structure {#fields}

This assumes `@example/project-loom` is an installed project-only package. Substitute your actual name and acceptable version range.

```json
{
  "schemaVersion": "0.6",
  "looms": {
    "@example/project-loom": "^1.2.0"
  }
}
```

| Field | Constraints |
| --- | --- |
| `schemaVersion` | Required string `"0.6"` |
| `looms` | Required map of package names to npm semantic version ranges. Accepts exact versions, ranges, or `*` |
| `models?` | Project selections by purpose, overriding the same global purposes. See [model selection](models.md#selection) |

`*` doesn't opt into prereleases. `latest`, paths, and URLs can't serve as version ranges here. Only the explicitly selected root is checked. Ancestor configuration and `package.json` can't substitute for its `intloom.json`.

## Installation Resolution {#resolve}

1. The name must be enabled in `looms`. To prefer a project installation, also declare it in the project's `package.json` under `dependencies` and install it with npm.
2. Kernel follows Node.js dependency lookup, including hoisted packages. Development-only or peer declarations can't identify a local installation. An optional dependency of the same name is unsupported.
3. When the project installation is absent, a compatible global project package can be used. Broken or incompatible local installations produce errors. A non-version npm source requires its actual local installation.
4. The selected version must satisfy `looms` and any applicable npm dependency range. Project selection won't install packages.

## Inspect and Run {#run}

```sh
intloom loom list --project ./my-project
intloom loom info @example/project-loom --project ./my-project
intloom run --package @example/project-loom --project ./my-project --input-file input.json
```

The project root is the working directory. You can't override it with `--work-dir`. The project must be outside Kernel's data directory. `config model ... --project DIR` changes shared selections, so check the scope first. See [config](../cli/commands/config.md#scope).
