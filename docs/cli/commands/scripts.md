# Scripts, JSON Output, and Exit Codes {#scripts}

In a script, use `--json` and check both the exit code and standard output. Success from `run` means the task was accepted. Read `result` to find out what it accomplished.

## Keep the IDs and Read the Result {#read}

This shell script assumes Hello Loom and `jq` are installed. It submits once, prints both IDs and [waits](result.md#wait) for up to a minute. For a package with multiple entries, include `--entry ID` in the submission.

```sh
request_id=$(node -p 'crypto.randomUUID()') || exit $?
printf 'requestId: %s\n' "$request_id" >&2
receipt=$(intloom run --package @intloom/hello-loom --field nickname=Ada \
  --request-id "$request_id" --json) || {
  code=$?
  printf '%s\n' "$receipt"
  exit "$code"
}
run_id=$(printf '%s\n' "$receipt" | jq -er '.runId') || exit $?
printf 'runId: %s\n' "$run_id" >&2
intloom wait "$run_id" --timeout 60 --json
```

`run --json` returns `runId`, `requestId` and `entryId` at the top level on acceptance. A Loom declared with `entry` uses `entryId: "main"`. With `run --wait --json`, the two submission IDs stay at the top level. Read `result.outcome.entryId` for a finished Run or `result.entryId` when the Run needs attention, for example to answer a question.

For a result query, read `result.status` first. Only when it's `ready` should you inspect `result.outcome.status.reason`, `value`, and `files`. A return value may be `false` or `0`, so test for the presence of the field.

## Handle Exit Codes {#codes}

| Code | What to do |
| --- | --- |
| `0` | The command succeeded. After reading an outcome, check the business requirements too |
| `1` | Inspect `error` or `result`. A record may be missing, a stop may need confirmation, or a run may have failed or been cancelled |
| `2` | Check command syntax, arguments, input encoding, JSON, environment variables, or an answer needing correction |
| `3` | `result` isn't ready or `wait` stopped early. Keep the ID and inspect `result.reason` when present |
| `130`, `143` | The CLI received `SIGINT` or `SIGTERM`. Check whether the submission was accepted |

## Recognize Failures in Code {#errors}

JSON mode never prompts for missing arguments. Read the object on standard output even when a command fails. Common `error.code` values include `USAGE_ERROR`, `INPUT_ERROR`, and `CLI_ERROR`. Check and build diagnostics usually appear in `result.issues`. A failed run's details appear in `result.outcome.error`.

When a build fails, `loom build` and `run --source` both report `sourceDir` and `result.issues`. If `previousBuild` is `true`, `dist/` still contains the previous build. `run --source` stops before submitting a Run.

If the submission reply was lost, look up the request ID with [receipt](receipt.md). Save a separate ID for each new task and limit what your logs reveal about inputs and answers. Help and version always print text.
