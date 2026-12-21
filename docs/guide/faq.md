# Common Questions {#questions}

First, check whether you have a Run ID. If you do, look up the original run before you submit the same task again.

## Why Didn't the Workspace Open? {#terminal}

In a macOS or Linux terminal, run `node --version` and `intloom --version` separately. If either command is missing, reopen the terminal and check the [installation steps](install.md). If you only see help, enter `intloom` directly in the terminal without redirecting output to a file.

## Why Is a Loom on the Website Missing from My Workspace? {#catalog}

The website lists featured Looms. The workspace shows installations in the current scope. [Install the corresponding version](find-looms.md), then check `intloom loom list`. If you originally opened a folder, you can open it from the same location again.

## Why Can't Intloom Save My Login or API Key? {#credentials}

If Intloom asks you to restore access to the system credential store, unlock your login keychain on macOS. On Linux, check that Secret Service is running in your current session and that its keyring is unlocked. Then select **Check connection again** in the workspace.

If you skipped optional dependencies when installing the CLI, [reinstall it](install.md#update) with those dependencies enabled. If prompted, [authorize the existing connection](../cli/workspace/providers.md#connect) again. Keep API keys out of configuration files and command arguments.

## Why Are Models Missing After I Signed In? {#model}

Signing in gives Intloom access to the account. You still need to choose models for each purpose. For Meeting Notes, press `m` in Run Setup and check both Default and Reasoning. See [choosing models](models.md#choose).

## Did My Submission Go Through Before I Closed the Terminal? {#submission}

Reopen the workspace and check the names and times in Run Session. If you have a Run ID, open its details. If you only have a request ID, [look up the receipt](../cli/commands/receipt.md). A request may still be in progress if you disconnected just after submitting it.

## Why Did the Task Complete Without a File? {#files}

Press `o` to read the Loom's response. Hello Loom returns text. Meeting Notes can return an explanation if the source is unsuitable or the minutes failed review. If a recorded file won't open, see [finding a file](results.md#missing).

## What If an Update Causes a Version Mismatch? {#version}

Check `intloom kernel status` and `intloom kernel upgrade --plan` with the new CLI. Use `intloom kernel upgrade --wait` to let active tasks finish. If your client is older than the service, update the client. Keep older versions away from upgraded data directories.

If the message suggests `intloom loom upgrade`, verify the package name and source, then run the suggested command. For example, `intloom loom upgrade @intloom/hello-loom` updates a recognized older installation without starting a task. Check it with `intloom loom info @intloom/hello-loom`. For other errors, check the author's compatibility notes and share a redacted diagnostic if needed.

## Is a Desktop App Available? {#desktop}

[Intloom Studio](../intloom/tools.md#studio) is still in development. For now, try the [interactive workspace](../cli/workspace/start.md) to use Intloom with your keyboard.
