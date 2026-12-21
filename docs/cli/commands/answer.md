# Answering a Question: answer {#answer}

`answer` takes a `QUESTION_ID`. A single run can ask several questions, each with its own ID.

## Read the Question First {#question}

```sh
intloom state RUN_ID --questions --json
intloom answer QUESTION_ID
```

The first command lists pending and deferred questions. Choose an item in `result.snapshot.state.questions` and put its `questionId` in the second command. In a terminal, omit the answer to receive a prompt. With `--json`, supply the answer directly.

## Match the Question Type {#forms}

Each command below is for a different question. For instance, imagine an editorial review Loom asks what to check. If its options have the values `figures` and `sources`, use the last line to request both.

```sh
intloom answer QUESTION_ID --yes
intloom answer QUESTION_ID --text "Confirm the sample size."
intloom answer QUESTION_ID --text-file ./reply.txt
intloom answer QUESTION_ID --choice figures
intloom answer QUESTION_ID --choice figures --choice sources
```

| Type | Accepted forms |
| --- | --- |
| Confirmation | `--yes` or `--no`; use `/true` or `/false` as a positional answer |
| Text | `--text TEXT`, `--text-file FILE`, or positional text. Use UTF-8 files or `-` for standard input |
| Single choice | `--choice VALUE` or the option's `value` directly. Use `--custom TEXT` when allowed |
| Multiple choice | Repeat `--choice`, adding `--custom` where allowed, or pass `'["figures","sources"]'` directly |

Choose flags or a positional answer. Escape a leading `/` in positional text or a single choice with `//`. For a custom single choice, you can also write `/custom 'Other text'`.

## Check the Receipt {#receipt}

With `--json`, read `result.status` first. When the question allows it, use `--defer` or `/defer` to answer later, or `--skip` or `/skip` to skip.

| Receipt | Exit code | Next step |
| --- | --- | --- |
| `accepted` | `0` | The answer or skip was accepted. The question is closed |
| `pending` with `result.question.status` set to `deferred` | `0` | Deferral succeeded. Use the same question ID to answer later |
| `pending` with `result.question.status` set to `pending` | `2` | Read `result.question.issues` and correct the answer using the same ID |

An `accepted` receipt means the validated answer is saved. If `result.resumeRequired` is `true`, [resume the Workflow](cancel-resume.md#resume) with its Run ID. Do not submit the answer again. A paused Workflow must resume before it can accept a pending answer.

With exit code `1`, `not-found` means you should check the question ID and data directory. `answered`, `skipped`, and `cancelled` mean the question is closed. Accepted answers are final. To check what was submitted, inspect [history](history.md).

A suggestion in the Loom's final result has no question ID to answer.
