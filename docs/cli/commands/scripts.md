# Scripts, JSON Output, and Exit Codes {#scripts}

Use `run --json` to get one response when a Run ends or needs attention. Check the exit code and standard output together. A successful Run can still decline to write a file.

```sh
intloom run @intloom/hello-loom --field nickname=Ada --json
```

Read `result.outcome.value` for the greeting. Keep the top-level `runId` and `requestId`. The selected operation is in `result.outcome.entryId` when finished and `result.entryId` when a question is pending. On exit `3`, read `result.reason`. For `question`, get the question ID from `result.questions` and [answer it](answer.md).

## Start in the Background {#read}

This shell script assumes Hello Loom and `jq` are installed. It submits once, prints both IDs and [waits](result.md#wait) for up to a minute. For a package with several entries, pass `--entry ID` to keep the same operation even if a future version changes the default. You can omit the flag to follow the declared default. Without a default, the script must specify an ID.

```sh
request_id=$(node -p 'crypto.randomUUID()') || exit $?
printf 'requestId: %s\n' "$request_id" >&2
receipt=$(intloom run --detach --package @intloom/hello-loom --field nickname=Ada \
  --request-id "$request_id" --json) || {
  code=$?
  printf '%s\n' "$receipt"
  exit "$code"
}
run_id=$(printf '%s\n' "$receipt" | jq -er '.runId') || exit $?
printf 'runId: %s\n' "$run_id" >&2
intloom wait "$run_id" --timeout 60 --json
```

`run --detach --json` returns `runId`, `requestId` and `entryId` at the top level on acceptance. A Loom declared with `entry` uses `entryId: "main"`. For scripts written for 0.8, use this form to keep receiving an immediate receipt. Replace `run --wait --json` with `run --json`.

For a result query, read `result.status` first. Only when it's `ready` should you inspect `result.outcome.status.reason`, `value`, and `files`. A return value may be `false` or `0`, so test for the presence of the field.

## Handle Exit Codes {#codes}

| Code | What to do |
| --- | --- |
| `0` | The command succeeded. After reading an outcome, check the business requirements too |
| `1` | Inspect `error` or `result`. A record may be missing, a stop may need confirmation, or a run may have failed or been cancelled |
| `2` | Check command syntax, arguments, input encoding, JSON, environment variables, or an answer needing correction |
| `3` | `result` is pending or `run` or `wait` needs attention. Check `result.reason` when present. A `wait` timeout also exits with `3` |
| `130`, `143` | The CLI received `SIGINT` or `SIGTERM`. Use `runId` to check the Run or `requestId` to look up acceptance. The Run can still incur charges |

## Recognize Failures in Code {#errors}

JSON mode never prompts for missing arguments. Read the object on standard output even when a command fails. Common `error.code` values include `USAGE_ERROR`, `INPUT_ERROR`, and `CLI_ERROR`. Check and build diagnostics usually appear in `result.issues`. A failed run's details appear in `result.outcome.error`.

When a build fails, `loom build` and `run --source` both report `sourceDir` and `result.issues`. If `previousBuild` is `true`, `dist/` still contains the previous build. `run --source` stops before submitting a Run.

If the submission reply was lost, look up the request ID with [receipt](receipt.md). Save a separate ID for each new task and limit what your logs reveal about inputs and answers. Help and version always print text.
