# package.json: Package Identity and Dependencies {#package}

The source npm package manifest, `package.json`, defines package identity, dependencies, and public metadata. Compiler generates a separate `package.json` for distribution. The Loom declaration in [loom.yaml](loom-yaml.md) supplies the display name and entry location.

## Minimal Package Manifest {#fields}

```json
{
  "name": "@example/my-greeting",
  "version": "0.1.0",
  "type": "module",
  "private": true,
  "description": "Receive a greeting using the name you supply.",
  "dependencies": { "@intloom/loom-sdk": "^0.9.0" }
}
```

[loom init](../cli/dev/init.md) writes `^0.9.0` for new packages. This npm range accepts stable SDK releases from `0.9.0` up to, but excluding, `0.10.0`. To reuse an existing manifest, declare an exact version or npm version range that includes the SDK used by the CLI. The `latest` tag cannot establish compatibility during initialization.

| Field | Type and constraints |
| --- | --- |
| `name` | Installable npm package name with optional scope. Each part starts with a lowercase letter or digit, followed by lowercase letters, digits, periods, underscores, or hyphens. Node.js built-in names are reserved |
| `version` | Complete normalized semantic version string, independent of the declaration format |
| `type` | Must be `"module"` |
| `private?` | Boolean. `true` prevents npm publication and survives the build |
| `description?` | One sentence for users |
| `dependencies?` | Map of package names to installable version or source strings |
| `devDependencies?` | Development tools and types, omitted from the built package |

You can also supply `license`, `author`, `repository`, `homepage`, `keywords`, `bugs`, and `engines`. Duplicate keys in one object are diagnosed, including nested objects. Compiler generates the distribution exports.

## Classify Dependencies {#dependencies}

Declare any package referenced by delivered JavaScript or declarations in `dependencies`. For instance, a public declaration referencing `CodeContext` requires consumers to resolve the SDK even with `import type`. A local `@intloom/cli` belongs in `devDependencies`. Omit it if you use a global CLI.

Compiler enables Node types when `@types/node` is declared. Use a development dependency for implementation-only use and a regular dependency when delivered declarations require it. Import the SDK's compatible Zod version from `@intloom/loom-sdk/zod`.

## Installation Constraints {#limits}

`peerDependencies`, `peerDependenciesMeta`, and `optionalDependencies` are unsupported. Distribution dependencies can't point to local files, directories, or development-only sources such as `workspace:`. Installable versions, ranges, tags, npm aliases, and remote URLs are supported.

Compiler checks direct imports and applicable version ranges. Verify tags, remote URLs, and transitive dependencies with an [independent installation](../develop/distribution.md#consumer). Use relative imports within the package and avoid self-references by package name.
