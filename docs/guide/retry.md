# Pausing, Cancelling, Resuming and Starting Over {#retry}

If you supplied the wrong material, you'll usually need a new run. If the material is unchanged and something went wrong partway through, check whether you can continue from the unfinished step.

| Your goal | In the run details | Run ID |
| --- | --- | --- |
| Pause a Workflow | Press `p`, then `y` to confirm | Same ID |
| Stop work permanently | Press `x` to request cancellation | Unchanged |
| Continue an eligible task | Press `r` to review the proposed retry | Same ID |
| Start over | Press `n` to prepare a new run | New ID on submission |

## Cancel Work in Progress {#cancel}

Open the details, check the ID, press `x`, then `y` to confirm. If the status says **Cancelling**, wait until the task ends. It may be too late to cancel once the task is finishing.

Exiting the workspace only closes the interface. Cancellation can't recall material sent to a model or automatically remove files already written.

## Resume from an Unfinished Step {#resume}

Suppose a service outage interrupted a Meeting Notes review. Once the service recovers, open the original run and press `r` to check whether you can resume. Review the proposed step and [check the files already saved](../principles/recovery.md#effects). Press `y` only if it's safe to repeat that work.

You can continue a paused Workflow and some failed or interrupted multi-step runs. Intloom uses the copy of the Loom saved for this run, even if you've since updated it. The copy and the original working directory must still be available. If Intloom can't yet confirm the earlier work has stopped, wait and check the original run again.

Cancelled and normally completed runs can't resume. A review that returned suggested corrections may have completed normally even though the minutes didn't pass.

## Start Over {#again}

To add more notes or start over, press `n` to open a new draft. The original input appears under **Full JSON input**. To use the same form as on your first run, switch to `prompt` or `files` with `←` and `→`, then paste the notes or choose a file again.

Check the material, models, and working directory before starting. A file at the original location may have changed.

If the installed Loom or its dependencies have changed, the workspace may ask you to select it again. Return to Loom Explorer and check the current version before starting a new run.

Another run can incur additional charges. If you're unsure whether the last submission went through, [look up the run](records.md) first.
