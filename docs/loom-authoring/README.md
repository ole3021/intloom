# Loom package definition and authoring

A **Loom** is a reusable, distributable capability package for Intloom. It defines a public entry, the input it accepts, its business behavior, and any resources or file artifacts it needs. A Loom is not a project directory, an AI model, or a task execution.

This is the current agreed contract for declaration format **`0.6`**. It supersedes the old Loom authoring tutorials. **Contract agreement does not mean framework support is available:** read [implementation status](references/status.md) before using an example or choosing dependencies.

## Reference

| Topic | Read for |
| --- | --- |
| [Package and declaration](references/package.md) | Package identity, `loom.yaml`, public input, dependencies, README and resources |
| [Code, Agent and Workflow](references/components.md) | Definition responsibilities, schemas, step data flow and control |
| [Execution model](references/runtime.md) | RUN/EXE boundaries, package resolution, directories, results and recovery |
| [Authoring and verification](references/authoring.md) | A minimal Code example, CLI usage and evidence required for delivery |
| [Implementation status](references/status.md) | Available behavior, unsupported contracts and interfaces not yet finalized |

The reference files own the contract. The [Agent authoring skill](SKILL.md) uses the same files rather than maintaining a second definition.

## Responsibilities

| Owner | Responsibility |
| --- | --- |
| Loom author | Business input, behavior, user-facing descriptions, resources and dependencies |
| SDK | Shared author definitions/types/contracts and the common definition-reading/validation core |
| Compiler | Project preparation, type/definition checks, build output and current-environment artifact loading; not independent installation or Kernel execution |
| CLI | Author commands/diagnostics and explicit Kernel runs of built or installed Looms; npm publishing remains future work |
| npm | Dependency installation, registry authentication and package distribution |
| Kernel | Package discovery/binding, execution, capabilities, resource lifetimes and runtime facts |

## Terms

- **Code:** a definition object whose `fn` performs business work.
- **Agent:** an author definition assembled into an executable agent by the Kernel using host configuration.
- **Workflow:** an ordered, branching process coordinated by the Kernel Runtime.
- **Step:** a named position in a Workflow. The current implementation accepts a Code or Agent in the same package. Nested Workflows and calls to another Loom are planned.
- **RUN:** one accepted invocation of a Loom. All Steps in a Workflow share its RUN.
- **EXE:** one invocation of a Code or Agent entry or Step. An Agent's Code tools share its EXE. Workflow coordination and Step transforms have no EXEs of their own.

## Who reads what?

- **Loom users** read the Loom's `description` and package `README.md`: purpose, required input, expected results and relevant limitations.
- **Developers** read this reference and study package source. A package README is not a framework tutorial or implementation log.
- **Coding agents** read [SKILL.md](SKILL.md) and load the relevant reference files on demand. This is an authoring aid, not a runtime Agent or Skill added to every Loom.

The Agent entry follows the [Agent Skills open format](https://agentskills.io/specification). Its directory contains the instructions and references needed for the authoring task; registering it with an agent client is a separate action.
