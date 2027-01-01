# Browsing Looms {#looms}

Press `n` in Runs, or press Space and select **Looms**. This lists the Looms installed in the current scope. Visit the [Loom Index](/looms) to find new ones.

If no Looms are installed, press `Enter` to open [version management](#versions) and choose whether to install or import a package. In a project, check which Looms are enabled in its `intloom.json`.

## Search and Inspect Details {#find}

1. Type a keyword such as `meeting` when the list opens. Search matches the name, description, and package name.
2. Press `↓` to move from search to the list. Select an item with the arrow keys and press `Tab` for details.
3. Check the name, version, required material, and model requirements. Use the arrow or page keys to scroll. Press `Tab` to return to the list.

Press `/` in the list to search again. Successive presses of `Esc` leave details, clear the search, and take you back.

## What Happens When I Press Enter? {#enter}

Read the launch hint first. Hello Loom needs a nickname, and Meeting Notes needs the original notes. Pressing `Enter` opens [Run Setup](setup.md) for either one.

For a Loom with several operations, press `Enter` to see their names, IDs and kinds. If the Loom declares a default, the workspace highlights it. Use the arrow keys to change the selection and press `Enter` to open its form. Press `Esc` to go back and try another. Each operation keeps its own draft during the session.

For a Loom with just one operation, `Enter` can start it immediately if it explicitly needs no input, all other conditions are met, and there's no draft waiting. Use `Tab` if you only want to read the instructions.

## Manage Versions {#versions}

From the standalone list, press `v` or choose version management from the Space menu. Press `i` to install a package by name or exact version, or `g` to import an existing global installation with its settings and data. Press `r` to refresh the list.

Select a version and press `Enter` to open it. Press `d` to make it the default, `u` on the default to upgrade it or `x` to remove the selected version. Review each change and press `y` to confirm. If a [shared data migration](../commands/loom.md#migrate) is required, selecting the new default can prevent older versions from running. Use `Esc` to leave the confirmation without changing anything.

## Why Is a Loom Missing or Unavailable? {#scope}

If you opened the workspace on a project folder, the list may differ from what you see with `intloom` alone. Opening a local build by path leaves installed versions unchanged.

For an unavailable item, check its installation with [loom list and loom info](../commands/loom.md). If the workspace suggests [loom upgrade](../commands/loom.md#upgrade), verify the source and run the displayed command in a terminal. Reopen the list to inspect the updated Loom.
