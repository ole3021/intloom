# Finding and Installing Looms {#find-looms}

The [Loom Index](/looms) lists Looms featured on the website. To see what's already installed on your computer, open the Intloom workspace and press `n`.

## Choose a Loom {#choose}

Check three things in the listing: whether you have the right material, whether the Loom requires AI, and whether it delivers what you need.

For example, [Meeting Notes](../../examples/meeting-notes/README.md) takes written notes and delivers highlights and a file if the minutes pass review. If you only have an audio recording, you'll need a transcript first.

Looms with similar names can come from different people. Verify the full name, version, and instructions provided by the author. Only install and run a Loom if you trust the source and understand what information and services it may access.

## Install Meeting Notes {#install}

After [installing Intloom](install.md), run:

```sh
npm install -g @intloom/meeting-notes
intloom loom list
```

Look for `@intloom/meeting-notes` and check its availability. If it's missing, run `intloom kernel status --json` while the local service is running. Compare `result.globalModulesDir` with the output of `npm root -g`. If the directory is missing or the paths differ, [check where the service looks for Looms](../cli/commands/kernel.md#modules).

Open the workspace, press `n`, and type `Meeting Notes`. Press `↓` to move into the list, select Meeting Notes, and press `Tab` to read the details. When you're ready, press `Enter` to open Run Setup and [configure models](models.md).

## Use a Loom Someone Shared with You {#shared}

If you received installation instructions, check the name and version against them. For a ready-to-run folder, confirm any additional installation requirements with the sender. For example, to open a folder called `meeting-notes` in your current location:

```sh
intloom ./meeting-notes
```

Opening the folder shows the Loom's details. It won't add the folder to the list of installed Looms. If you received source files, ask the sender for a built version or [build instructions](../develop/distribution.md).

## When Does the Installed Version Change? {#updates}

The workspace uses the version you installed. If `intloom help loom` lists `upgrade`, you can update the global installation of Meeting Notes and check its requirements without starting a run:

```sh
intloom loom upgrade @intloom/meeting-notes
intloom loom info @intloom/meeting-notes
```

[Upgrade](../cli/commands/loom.md#upgrade) installs the release tagged `latest` only if it is newer. Review the updated requirements before running it. If the help lists only `list` and `info`, [update the CLI](install.md#update) or follow the author's installation instructions.

Providing an exact version to [run](../cli/commands/run.md#target) can also replace the installation, including with an older version.
