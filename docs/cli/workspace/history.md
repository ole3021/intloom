# Reading Run History {#history}

In run details, press `h` for the full sequence of events or `l` for execution events. To find out why minutes weren't saved, locate the last review and look at what followed.

## Locate a Step {#step}

1. Press `/` to search for a step such as `review` or `recheck`. Press `↓` to return to the list. Use `t` to cycle through event types.
2. Select a record and press `Enter` for details. On rows with an execution ID, press `e` to inspect that invocation.
3. Press `Esc` to leave the record. Press `h` to return to the full history and clear the search and event filter. Press `g` to pause or resume following new entries. The task keeps running.

For example, search for `review` and find the row where that step was committed. If `save` comes next, the first draft passed. If `revise` comes next, the draft needed changes. If you only see the start of a step, look for its completion or failure.

## Understand Models and Usage {#usage}

Press `h` for the full history, then `/` to search for `agent-receipt`. Press `↓`, select the Agent receipt for the step, and press `Enter` to inspect the model, requested reasoning effort, and effort reported by the service. A request using the service default may omit the level.

Usage totals appear in **Run context**. If it's hidden, press `Esc` to leave the receipt, then `c` to show it. A figure followed by `2/3` means two of the three AI executions reported that figure. The remainder is unknown. Reasoning tokens are already included in output tokens, so avoid adding them twice.

## Share Troubleshooting Information {#share}

Details can contain source material, answers, and model responses. Remove sensitive content before sharing. To retrieve a specific record by ID or see just failures, use the [history command](../commands/history.md).
