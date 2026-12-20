# New-task reuse evaluation

The baseline evaluator and its frozen specification are unchanged. `reuse-specifications.json` defines additional task input, with exactly the same `cases[caseId].taskText` for all three packaging groups. Reuse the existing capability archive without changing its version or source; generate a new independent product in an empty workspace.

```sh
node evaluation/evaluate-reuse.mjs --case A --workspace /absolute/project --output /absolute/result.json
```

The runner first invokes the original evaluator, preserving its full result in a `-baseline.json` companion file. It then executes the additional blackbox checks: six for CSV inventory input, four for release-ready queues, and four browser checks for next-week editorial duplication. Combined check counts are A 29, B 28, and C 23. These counts are deterministic acceptance groups, not independent model samples. The output retains baseline and increment subtotals, commands, browser evidence, failures and timing; exit 1 still writes the report.

`--skip-baseline` exists for evaluator negative controls. Such output explicitly reports `baselineSkipped:true` and cannot establish complete backwards-compatible reuse. Formal reuse evaluation must omit this flag.

All extra validation data is new to this experiment. The evaluator does not read formal generated results to derive its criteria. Syntax checks and empty-product negative controls validate the evaluation tooling only; they do not demonstrate successful product reuse or subjective quality. No subjective score is assigned here.

The requested examples are checked for consumability, but README explanatory quality, visual identity quality and generated tests' substantive coverage still require separate review. Functional success alone does not establish those properties.
