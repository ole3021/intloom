# Tests

- `engineering/`: checks for the workspace and retained release tooling.
- `e2e/npm/`: independent 0.6.0 archive installation, declaration and persistence checks, and real Kernel execution of Hello, both Trip Planner examples, Meeting Notes and a project Loom fixture. Checks connect business results with persisted RUN, EXE, Step, tool and Storage records. Model responses are scripted, not live.
- `integration/`: the focused Hello checks use controlled time/weather without a Kernel RUN. Meeting Notes builds a fresh Loom and uses the real Kernel Workflow and model adapter with scripted model responses; it is not live-provider or independent archive verification.

Package-owned tests live next to their implementation. See [development and verification](../docs/maintainers/development.md) for commands and coverage boundaries.
