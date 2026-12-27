# Local Data and Security {#security}

Before running a Loom, check whether you trust its source and whether you're allowed to share the material with the services it uses.

## What Can a Loom Access? {#access}

A local Loom can read and write files, run commands, and access the network with your account's permissions. Selecting a meeting transcript tells the Loom which document to use. It doesn't limit the Loom's access to that file.

Instructions and permission summaries describe intended use. Intloom doesn't currently isolate a Loom from the rest of your computer or ask for approval before every operation. Only install and run Looms from trusted sources.

## What Might Leave My Computer? {#services}

- Meeting Notes sends meeting content to the models you choose. For an online service, make sure you can share the material and check the provider's data policies.
- Hello Loom requires no AI model, but it requests local weather from wttr.in. The service sees your public IP address. Your nickname stays out of the request.
- With the built-in [web tools](../../skills/loom-develop/references/code.md#public-web-research) enabled, Looms can send search terms and public URLs to Tavily. Requests may incur charges. A Loom can pass retrieved material to a model or save it in the Run.

Keep keys and private links out of task materials, answers and screenshots. Use the model authorization prompt for model credentials. For web access, supply `TAVILY_API_KEY` only to the shell command that starts Kernel. Never pass it to a Loom with `--env`.

## What's Stored Locally? {#where}

Intloom uses `~/.intloom` in your home folder by default. It contains settings, installed versions, Kernel runtimes, Run records, retained Loom builds, automatically assigned working folders and Store backups. The development launcher uses `~/.intloom-dev`. Use `--data-dir` to choose a directory explicitly. Authorization credentials are kept separately in the system credential store.

Run records may include text you supplied, submitted answers, model responses and file locations. Even a rejected answer may leave a record. Search previews can show excerpts. Workflows can also keep copies of selected input files. Answers that you have yet to submit stay in the client.

If you chose another working directory, it may contain your results. When sharing minutes, select just the file you want to share.

## How Can I Protect and Back Up My Data? {#backup}

1. Use a trusted computer and account. The local service accepts only connections from this computer and has no additional login check. Local programs that can connect may read information or start operations.
2. Before backing up, let tasks finish, exit the workspace, and run `intloom kernel stop`. Confirm the service has stopped, then copy the entire data directory.
3. Back up original materials, projects, and files saved elsewhere separately. Keep backups private and avoid sharing your entire data directory. You may need to sign in to model services again after restoring on another computer.

The workspace doesn't offer a way to clear all data for one task. Removing individual files from the data directory by hand can affect other tasks. See [Managing Runs](records.md).
