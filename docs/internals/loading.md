# Building and Loading a Loom {#loading}

A build produces executable modules and a description of those modules. Kernel can show the required input and models by reading the description alone. When a Run starts, it loads the executable definitions and checks that they agree with the selected build.

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-loading-compact.svg" width="336" height="540" />
    <img src="../diagrams/internals-loading.svg" width="720" height="415" alt="Compiler loads the compiled modules to read the selected definitions, then loads the assembled package to verify its definitions and files. Kernel retains the build and dependencies. Preview reads the manifest; execution loads the retained modules." />
  </picture>
</figure>

## Why Inspect Twice? {#inspection}

When building Meeting Notes, Compiler first needs to discover which Agents and Skills the entry selects. Merely listing the source directory would also find unrelated definitions. Compiler loads the compiled modules, reads the selected Workflow, and gathers its Skill directories and model requirements.

The second load starts from the assembled package's own references. Compiler compares the resulting definitions and files with the expected ones. This catches a missing packaged reference or a definition that changes between loads. [check and build](../reference/build.md) both run these inspections. Top-level module code runs in each process.

## What Identifies an Installation? {#identity}

The package name and version identify the release. Rebuilding modified source at the same version can change `buildId`, which covers the manifest and delivered files. Resolving a different dependency tree can also change `installationId` even when the package itself is unchanged.

Kernel verifies and retains the selected build with its runtime dependencies. A later continuation needs that retained installation. A new build at the same real local path can still share the Loom's [business storage](../reference/storage.md#scope) without changing the code of an earlier Run.

## Which Data Does a Version Use? {#versions}

Managed versions share settings and a Loom Store. Importing a global npm installation preserves its original data identity. Running an exact version leaves the default unchanged. A project's dependency and data choices stay separate.

Kernel compares the Store's applied migrations with the release's ordered list. An earlier Run that can still resume blocks conversion. Once those Runs are resolved, Kernel converts and validates a copy, then commits the new Store and default together. If validation fails, the original data remains active. See [migration requirements](../reference/storage.md#scope).

## What the Preview Can Tell You {#preview}

Meeting Notes advertises text or a single file, plus `default` and `reasoning` model purposes. The workspace can prepare controls from those hints without running a business callback. An executable refinement, such as consistency between a review verdict and its issue list, is evaluated during execution.

`run ./dist` uses an existing build. If preparation failed, an older `dist/` may still be present. Verify [build output](../cli/dev/build.md#output) before [submitting a Run](execution.md).
