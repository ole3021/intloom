# Testing a Loom {#testing}

Define correctness in terms you can check, then choose a test method. For minutes, verify both that dates and commitments remain accurate and that a failed review really does withhold the file.

## Start with Checks That Need No Model {#rules}

Use fixed inputs for validation, formatting, and filename rules. The Meeting Notes tests check for exactly one source, consistent review decisions, escaping of Markdown characters, and handling of reserved characters in filenames.

To run these tests in a fresh checkout of Intloom, use the [repository's Node.js and Bun versions](../maintainers/development.md). From the repository root, install the dependencies and build the SDK before running the example tests:

```sh
bun install --frozen-lockfile
bun run --cwd packages/loom-sdk build
bun run --cwd examples/meeting-notes test
```

All four tests should pass. These commands are specific to the Intloom repository.

In your own Loom, test pure calculations and formatting separately. For a transforming schema, check both which raw inputs pass and what values they produce.

For several operations, run each with `--entry ID` and check `result.outcome` in each JSON response. If you declared `defaultEntry`, also omit `--entry` once and verify `result.outcome.entryId`. An unknown ID should fail without starting a Run. For a project-only Loom, test one operation's output with another operation in the same Intloom project. Repeat the write, try an invalid value and inspect the actual file or stored value. Check that another project starts with its own data. The [project-only example](../../skills/loom-develop/references/verification.md#test-a-project-only-loom) runs without a model.

## Exercise Branches with Scripted Replies {#branches}

Use the [Monday meeting transcript](../guide/run.md#input) from the [design exercise](design.md#acceptance). Have a test service return a draft that says “The team agreed to deliver on Friday.” Script the review to flag the unsupported deadline and the revision to mark Friday as tentative. Check that `revise` receives that feedback and the saved file contains the correction.

Vary the replies and the source to exercise each branch. Check both history and results:

| Condition | Expected observations |
| --- | --- |
| Empty file | Only `prepare` runs. No model request or finished file |
| First draft passes | `review` leads to `save` without `revise` |
| First draft fails, revision passes | `revise` and `recheck` run. The file contains the revised draft |
| Both reviews fail | Normal completion with an issue list and no finished file |
| The review reply and its format correction both violate the schema | The Run fails. History shows both requests in the same Agent Execution |

## Check What the Model Understood {#quality}

Scripted replies let you test which steps ran and which draft was saved. To evaluate the model's judgment, run the same transcript several times with a model you're allowed to use. Have a person compare each set of minutes with the original:

- **Commitment:** Chen will contact the client and report back by Wednesday. A draft that assigns Chen a Wednesday delivery deadline changes the commitment.
- **Proposal:** Lin suggested Friday for the first draft. The date still needs confirmation. Simply mentioning Friday doesn't establish whether the minutes got this right.

Record omissions and invented commitments separately. Compare how often each appears across runs, including in drafts that passed review.

## Run a Fresh Build {#run}

First, create `input.json` in the Loom source directory. Use `{"prompt":"Ada"}` for the [starter greeting](first-loom.md) or `{"nickname":"Ada"}` if you [made the nickname required](entry.md).

```sh
intloom loom build
intloom loom info ./dist --inputs
intloom run ./dist --input-file input.json --json
```

Continue after each command succeeds. Replace `RUN_ID` with the `runId` from the receipt and check the records when the run ends:

```sh
intloom history RUN_ID --json
intloom result RUN_ID --json
```

Both versions should return `Hello, Ada!`. Try an invalid input, such as an empty string for the required nickname, to check the error. For file-producing tasks, inspect actual contents as well as counts.

Before distribution, [review your design](practices.md) and [verify an independent installation](distribution.md#consumer). Record versions, inputs, expectations, and results, identifying which services were simulated.
