# Browsing Looms {#looms}

Press `n` in Run Session, or press Space and select **Loom Explorer**. The explorer lists installations in the current scope. Visit the [Loom Index](/looms) to find new ones.

## Search and Inspect Details {#find}

1. Start typing a keyword such as `meeting` when the explorer opens. Search matches the name, description, and package name.
2. Press `↓` to move from search to the list. Select an item with the arrow keys and press `Tab` for details.
3. Check the name, version, required material, and model requirements. Use the arrow or page keys to scroll. Press `Tab` to return to the list.

Press `/` in the list to search again. Successive presses of `Esc` leave details, clear the search, and take you back.

## What Happens When I Press Enter? {#enter}

Read the launch hint first. Hello Loom needs a nickname, and Meeting Notes needs the original notes. Pressing `Enter` opens [Run Setup](setup.md) for either one.

If a Loom explicitly needs no input, all other conditions are met, and there's no draft waiting, `Enter` can start it immediately. Use `Tab` if you only want to read the instructions.

## Why Is a Loom Missing or Unavailable? {#scope}

If you opened the workspace on a project folder, the list may differ from what you see with `intloom` alone. Opening a local build by path doesn't install it globally.

For an unavailable item, check its installation with [loom list and loom info](../commands/loom.md). If the workspace suggests [loom upgrade](../commands/loom.md#upgrade), verify the source and run the displayed command in a terminal. Reopen the list to inspect the updated Loom.
