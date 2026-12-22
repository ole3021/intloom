# From a Component Return to a Delivered Result {#delivery}

Kernel records business values, confirmed file writes, and declared-output checks separately. During finalization it combines them with the Run's technical conclusion. This lets a client report a valid review decision without a file, or recover a file receipt from a failed Run.

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-delivery-compact.svg" width="336" height="478" />
    <img src="../diagrams/internals-delivery.svg" width="720" height="356" alt="Kernel records the validated return value and confirmed writes separately. It cleans up, checks declared paths, then commits the result and ended status. Clients can inspect value, files and outputs independently." />
  </picture>
</figure>

## Choosing the Business Value {#value}

Code and Agent entries may adapt a successful return with `toEntryOutput`. The component record keeps its own value. If the adapter fails, the internal value isn't delivered as a fallback. A Workflow validates every normal exit against `outputSchema` before committing the return. Its caller receives the entire value, including `null` or business fields named `data`, `error` or `next`.

For Meeting Notes, a second failed review ends the Workflow with review feedback. `status.reason` is `completed`. The user can read the issues in `value`, and `files` is empty because `save` never ran.

## Recording a Write {#write}

On approval, Meeting Notes renders Markdown and calls `fs.write` (`deliver: true`). Kernel writes the text to a temporary file in the target directory, then tries to create the destination without replacing an existing file. On `EEXIST`, the Loom tries the next numbered name. It reports the chosen name only after success.

Kernel records an eligible write immediately, before the Workflow step commits. History keeps each write; `files` keeps the latest per path. Cancellation or a subsequent failure can't undo a completed write.

## Checking a Location Later {#locate}

For Code entries with declared paths, `outputs` summarizes the check performed at finalization. An existing file may pass without a write in this Run. Conversely, the dynamically named Meeting Notes file can have a receipt with `outputs.status: "none"`.

When a user opens a recorded file, the client asks Kernel to verify the path again. It must still resolve to a readable regular file inside the working directory and outside the Run's temporary directory. This check can't establish that the contents are unchanged. See [file delivery rules](../reference/files.md) and [result --locate](../cli/commands/result.md#locate).
