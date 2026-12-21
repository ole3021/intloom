# Managing the Local Service {#service}

The workspace and individual commands use the same local service to manage tasks. Usually you can just close the workspace. Inspect the service when updating Intloom, backing up data, or troubleshooting a connection.

## Inspect the Current Service {#status}

Press `s` in Run Session or press Space and select **Kernel service**. A running service shows its instance ID, versions, data directory, and active runs. Press `u` to refresh. Checking status alone won't start the service.

If you have several workspaces, check the data directory first. Stopping or restarting the service affects every workspace using it.

When a new CLI opens the workspace, it may ask you to review a [Kernel upgrade](../commands/kernel.md#upgrade). Check the list of tasks to be paused or cancelled. Choose to wait if a retry could create duplicate work or charges.

## Start, Stop, or Restart {#actions}

When the service is stopped, select **Start Kernel** and press `Enter` to start it. When it's running, select **Stop Kernel** or **Restart Kernel** and press `Enter` to review the confirmation.

If tasks are active, press `Esc` and let them finish. Only press `y` if you're willing to cancel **all active executions on this service**, including Code and Agent calls waiting for answers. Pending submissions may also be rejected. Paused Workflows and independent Workflow questions survive a normal stop.

After restarting, check the original run details. The service checks interruptions, but a restart by itself won't retry failed steps. See [Managing Tasks](actions.md#resume).

## After a Disconnect {#disconnected}

You may still see the last known information. Press `u` to check again. If you just submitted a task, return to Run Session to look for it first. If the workspace won't open, check status with the [kernel command](../commands/kernel.md).
