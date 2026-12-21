# Finding and Installing Looms {#find-looms}

The [Loom Index](/looms) lists Looms featured on the website. To see what's already installed on your computer, open the Intloom workspace and press `n`.

## Choose a Loom {#choose}

Check three things in the listing: whether you have the right material, whether the Loom requires AI, and whether it delivers what you need.

For example, [Meeting Notes](../../examples/meeting-notes/README.md) takes written notes and delivers highlights and a file if the minutes pass review. If you only have an audio recording, you'll need a transcript first.

Looms with similar names can come from different people. Verify the full name, version, and instructions provided by the author. Only install and run a Loom if you trust the source and understand what information and services it may access.

## Install Meeting Notes {#install}

After [installing Intloom](install.md), run:

```sh
intloom loom install @intloom/meeting-notes
intloom loom list
```

Look for `@intloom/meeting-notes` and check its availability. If you already installed it globally with npm, use `intloom loom install @intloom/meeting-notes --from-global` to keep its data and settings. If the import cannot find it, [check the global directory](../cli/commands/kernel.md#modules).

Open the workspace, press `n`, and type `Meeting Notes`. Press `↓` to move into the list, select Meeting Notes, and press `Tab` to read the details. When you're ready, press `Enter` to open Run Setup and [configure models](models.md).

## Use a Loom Someone Shared with You {#shared}

If you received installation instructions, check the name and version against them. For a ready-to-run folder, confirm any additional installation requirements with the sender. For example, to open a folder called `meeting-notes` in your current location:

```sh
intloom ./meeting-notes
```

Opening the folder shows the Loom's details. It won't add the folder to the list of installed Looms. If you received source files, ask the sender for a built version or [build instructions](../develop/distribution.md).

## When Does the Installed Version Change? {#updates}

The workspace normally uses your default version. To update Meeting Notes and check its requirements without starting a run:

```sh
intloom loom upgrade @intloom/meeting-notes
intloom loom info @intloom/meeting-notes
```

[Upgrade](../cli/commands/loom.md#upgrade) checks npm's `latest` release. Review the author's notes first. An update may migrate shared data and prevent earlier versions from running. If the command is missing, [update the CLI](install.md#update).

Providing an exact version to [run](../cli/commands/run.md#target) leaves the default unchanged. Use `intloom loom versions` to see installed versions and `intloom loom use NAME@VERSION` to select a default.
