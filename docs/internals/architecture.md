# Intloom Architecture {#architecture}

The Loom SDK defines what an author can declare. Compiler turns those declarations and their implementations into an installable package. Kernel selects a build, runs it, and records the outcome. The CLI connects authors and users to these operations.

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-architecture-compact.svg" width="336" height="498" />
    <img src="../diagrams/internals-architecture.svg" width="720" height="442" alt="Compiler builds the Loom from SDK definitions, TypeScript and resources. Kernel selects a local build or an installed npm package, manages execution, models, tools and records, and reports progress and results to the CLI." />
  </picture>
</figure>

## Where the Business Rules Live {#roles}

Meeting Notes defines which inputs are valid, how to distinguish a proposal from a decision, and when a draft can be saved. Those decisions travel with the Loom. Kernel understands the components, their order, and their input and output contracts. It doesn't decide whether the meeting actually confirmed a date.

Compiler and Kernel use the same SDK readers to interpret selected exports. They create separate instances of the executable functions and schemas. The [compiled manifest](../reference/artifact.md) describes what should be present when the package loads.

## Who Owns a Running Task? {#host}

The terminal workspace and command-line scripts are clients of a local Kernel service. One scheduling host owns a data directory at a time. The service can keep a Run active when a terminal closes. A later client using the same directory can open the Run by ID.

`runtime.json` helps clients discover the service. The SQLite ownership record decides which host can schedule work. A local service runs from a verified copy of Kernel and its dependencies. Updating the CLI leaves that copy intact.

The [upgrade plan](../cli/commands/kernel.md#upgrade) uses a separate control protocol. A candidate loads its code before the old host gives up ownership. Only then can the candidate open the database, apply system migrations and start scheduling. Clients cannot automatically switch to an older Kernel.

Applications can also use `openKernel()` to host Kernel directly. The application then owns the host's lifetime and must close it. Closing an embedded host cancels active work. Both paths share the operation contracts. Studio doesn't yet provide a Run interface.

## Process Boundaries {#processes}

Kernel manages scheduling, storage, model access, and cancellation. A managed Node.js process loads the Loom and invokes author code. Provider-backed calls use a separate provider process. A process boundary helps the host supervise work; local code still runs with the user's privileges.

Next, follow [a build from source to a selected installation](loading.md). For the host interfaces, see the [Kernel maintainer guide](../../packages/kernel/README.md).
