# Framework audit probes

These deterministic probes validate framework boundaries. They are not formal model runs and are not any of the nine case implementations.

Run `node experiments/professional-capability-v2/audit/probes/run.mjs` from the repository root after building the four framework packages. The script builds a new Code Loom, invokes a packaged child-process harness through the Kernel, verifies a delivered file and stored state, and checks schema and process-failure behavior.
