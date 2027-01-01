# Reading Results and Files: result {#result}

`intloom result RUN_ID` reads the latest outcome. If the run hasn't finished, the command reports that the result is pending. Check the same ID again later.

## Wait for a Result {#wait}

```sh
intloom wait RUN_ID --timeout 60 --json
```

`wait` follows the same Run until it finishes or needs attention. Omit `--timeout` for no time limit, or supply 1–2147483 whole seconds. Timing out or pressing `Ctrl+C` stops the waiter and leaves the Run alone. JSON includes `result.status` and `result.reason`:

| Reason | Exit | Next action |
| --- | --- | --- |
| `completed` | `0` | Inspect `result.outcome` for the business value and delivered files |
| `failed`, `cancelled` | `1` | Check `result.outcome.error`, `failedStep` when present, and [history](history.md) |
| `not-found` | `1` | Check the ID and data directory |
| `question` | `3` | Read `result.questions`, then [answer](answer.md) by question ID |
| `paused`, `interrupted` | `3` | Inspect [state](state.md) and [resume](cancel-resume.md) when eligible. A saved answer may still require continuation |
| `timeout` | `3` | Wait again or check progress |

Invalid arguments exit with `2`. `Ctrl+C` exits with `130`. A ready outcome has the same contents as `result`, including `entryId`, `entryKind` and `buildId` for new Runs. Older records may omit these fields.

## Check Readiness {#ready}

```sh
intloom result RUN_ID --json
```

| `result.status` | Meaning | Exit code |
| --- | --- | --- |
| `not-found` | No such run in this data directory | `1` |
| `not-ready` | No outcome yet. Check progress with [state](state.md) | `3` |
| `ready` | The outcome is in `result.outcome` | `0` for completion, `1` for failure or cancellation |

When ready, check `outcome.status.reason`, then read the content. `completed` means the Loom finished as designed. For example, Meeting Notes can finish by returning review feedback explaining why it saved no minutes.

For Meeting Notes, read `result.outcome.value.summary` for the explanation and `result.outcome.files` for confirmed writes, including any made before an interruption.

When `result.outcome.value.data` is present, you can use these fields in a script:

| `delivered` | `reason` | What happened |
| --- | --- | --- |
| `true` | `delivered` | Meeting Notes saved the minutes |
| `false` | `empty_input` | The source file was blank |
| `false` | `not_meeting` | The source didn't contain usable meeting notes |
| `false` | `review_failed` | The revised draft failed the second review |

Older builds of Meeting Notes can omit `data`, even on a new run. If it's missing, check the summary and file receipts.

## Inspect Part of an Outcome {#parts}

```sh
intloom result RUN_ID --value
intloom result RUN_ID --files
intloom result RUN_ID --outputs
```

Use one option at a time. With `--json`, the selected field remains under `result.outcome`.

- `value` contains the Loom's public return value. It can be absent or explicitly `null`, `false`, or `0`. The default text preview shows an empty string as `""`. Use `--json` to check the exact type.
- `files` records confirmed writes. The records survive a subsequent failure or cancellation.
- `outputs` reports checks on declared output locations. A Loom can deliver dynamically named files even without declarations.

## Is the File Still Accessible? {#locate}

Replace `ABS_PATH` with the full absolute path from `files` and query it separately:

```sh
intloom result RUN_ID --locate ABS_PATH --json
```

`available` means the recorded file is readable and still inside the working directory. `not-recorded` means there's no receipt, `outside-work-dir` means the path leaves that directory, `unavailable` means the file can't be accessed now, and `not-found` means the run is missing. Only `available` exits with `0`.

A location mentioned in text is a hint. A receipt can't prove the contents are unchanged after a rename or replacement. To open a file in a desktop application, see [workspace file actions](../workspace/details.md#files).
