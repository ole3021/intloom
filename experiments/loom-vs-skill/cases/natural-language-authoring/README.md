# Natural-language authoring probe

A Codex agent translated `requirements.md` into the persisted Code Loom under `loom/`. It did not inspect the main experiment's Case B/C implementations. The generated package is compiled once per verification campaign and reused unchanged by Kernel and the generic external executor.

From the experiment directory, run:

```sh
node cases/natural-language-authoring/verify.mjs
```

The command uses the experiment's existing SDK, Compiler, Kernel and Zod dependencies. It checks and builds the source, then runs six fixed inputs through each runtime in separate work directories. It retains fresh raw receipts and artifacts under `logs/nl-*` and writes the latest campaign summary to `results/natural-language-authoring.json`.

Five valid inputs cover lowest eligible cost, security rejection, budget rejection, optional security, and ties. One incomplete input must be rejected before delivery. The verifier checks fixed expected values and actual JSON/Markdown files; it does not import the business function or trust a runtime success flag. Model execution calls are zero. Authoring took place in the current AI conversation, whose token cost was not metered here.

This is a target-format feasibility check. It does not compare AI authoring with a human baseline, evaluate subjective professional quality, or establish reliability on arbitrary natural-language specifications. See `findings.md` for the measured outcome and limits.
