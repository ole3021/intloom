# Controlled A package evolution: version 1.1.0

This directory prepares three equivalent evolution packages. It does not replace the frozen formal or reuse packages. Model execution is scheduled separately by the experiment coordinator; `prepare.mjs` and the deterministic preflight do not call a model.

The three packages preserve the public A input fields, output schema, package identities and StreamQL product contract. Compared with version 1.0.1, they add:

- An independent final Reviewer after the integrator. The Reviewer may inspect and test the product, writes an evidence-bearing review, and does not repair product code.
- Bun as the tool for running the generated regression suite. Node remains the production runtime and the capability launcher runtime.
- Six deterministic Node consumer checks: public engine import; compound query with stable ordering, null handling and immutability; aggregate semantics; CLI JSON output; CLI parse-error envelope; README public API examples and null documentation.
- A changed collaboration sequence: integration, Bun regression tests, Node consumer acceptance, independent review, then approved delivery. A failed gate fails the attempt without a hidden repair loop.

The new requirements are internal enforcement of the existing product contract and version 1.0.1 documentation refinement. The acceptance fixture is newly authored from the public contract; it does not distribute the external evaluator or its private datasets. The Reviewer is part of the tested capability, not an external blinded evaluator.

The same new harness and acceptance file must have equal SHA-256 hashes in all three packages. Build/install commands, timings, source line changes, archive hashes and byte-level installed-file verification are recorded in `prepared.json` after preparation succeeds. `preflight/results.json` only verifies the local Node/Bun test interface using a small deterministic fixture; it does not prove future generated products pass either tool.

To run one professional evolution sample after scheduling authorization:

```sh
node experiments/professional-capability-v2/evolution/v1.1.0/run-professional.mjs \
  --group original --model gpt-6.2-astra --effort xhigh
```

Select `skill` or `loom` for the other groups. Each command uses the new consumer's installed archive, writes to an isolated `runs/GROUP` directory, retains prior attempts, and also invokes the independent A evaluator after the capability exits. Successful execution normally has four real model sessions: two parallel workers, the integrator and the new Reviewer. This adds one Reviewer session per group relative to the reconstructed baseline; duration is unknown until measured. No fixed token budget is added.

The script refuses to overwrite a started attempt. It records the requested model and effort, while observed session configuration remains explicitly unknown until independently checked. Results use `real_model_evolution`, not formal or reuse. A successful single sample would support the specific extension and integration path, not a general quality improvement, maintenance saving or preferred framework claim.

Bun 1.4.4 and Node 26.13.0 were available during preparation. Consumers need Bun on PATH in addition to the unchanged Node/Git/Codex prerequisites. The Loom development source links to the prior isolated evolution consumer's installed development dependencies for building; the new runtime consumer is installed from complete archives and must have no author-source symlink.
