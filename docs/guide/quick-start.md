# Quick Start {#quick-start}

Try **Hello Loom** for your first run. Enter a nickname to receive a personal greeting and the local time. You don't need an AI account or model.

## Install Intloom and Hello Loom {#install}

On macOS or Linux, open a terminal, enter this command, and press Enter:

```sh
node --version
```

If you see `v26.4.0` or later, you're ready. If the command isn't available or the version is older, [install Node.js](install.md#node) first.

Check the package names, then run:

```sh
npm install -g intloom
intloom loom install @intloom/hello-loom
```

When installation finishes, open the workspace:

```sh
intloom
```

If the workspace opens in Chinese, you can [switch to English](../cli/workspace/start.md#language).

## Enter a Nickname and Start a Run {#start}

When you start the run, Hello Loom asks wttr.in for nearby weather. The service can see your public IP address. The request leaves out your nickname. You'll still get a greeting and the time if weather information is unavailable.

1. In Runs, press `n` to open Looms.
2. Type `Hello` to search. Press `↓` to enter the list, select **Hello Loom**, and press `Enter`.
3. Run Setup opens the `nickname` editor. Type a short name such as `Ada`. Use one line, up to 50 characters. Some emoji [count as more than one character](../../examples/hello-loom/README.md#what-you-provide).
4. Press `Tab` to move to **Start Run**, then press `Enter`. A run is one attempt to complete your task.

## Read Your First Result {#result}

The workspace opens the details of your run. When the run completes, the result appears automatically. Press `o` to return to it from history. Look for your nickname in the greeting and check the time and time zone against your computer.

The result is text, so there's no file to download. Press `Esc` to work your way back to the list. You can return to this run later. Press `Ctrl+C` to exit the workspace.

Ready to prepare meeting minutes? [Install Meeting Notes](find-looms.md#install), then [connect to an AI service and choose a model](models.md).
