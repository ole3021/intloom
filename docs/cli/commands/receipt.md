# Looking Up a Submission: receipt {#receipt}

If the connection dropped during submission, look up the request ID first. An accepted request gives you the original Run ID so you can follow its progress.

## Keep the Request ID Before Submitting {#request}

`run` normally generates the ID. For recovery in a script, generate a fresh UUID, save it in your task record, and pass that same value to `--request-id`:

```sh
request_id=$(node -p 'crypto.randomUUID()')
printf '%s\n' "$request_id"
intloom run --package @intloom/hello-loom --field nickname=Ada --request-id "$request_id" --json
```

The shell variable lasts only for this terminal session. In another terminal, replace `REQUEST_ID` with the saved value. Include the same `--data-dir` if you specified one originally.

```sh
intloom receipt REQUEST_ID --json
```

## Act on the Receipt {#status}

| `result.status` | Meaning | Next step |
| --- | --- | --- |
| `found` | The submission was accepted | Use `result.runId` with [state](state.md) |
| `not-found` | There's no receipt in this directory yet. Exit code `1` | Check the ID and directory, then look again later |

The original submission may still be in progress when a receipt is missing. If the connection breaks during submission, `run --json` may also include the ID and lookup command in `error.info`. The CLI won't resubmit automatically.

An accepted request ID belongs to one run. Reusing it produces a conflict with the original run reference in `error.details`. Use a fresh ID when you've decided to start a separate task.
