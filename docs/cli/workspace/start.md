# Opening the Interactive Workspace {#workspace}

Enter `intloom` in a terminal to open the workspace. It starts in **Runs**, where you can begin a new task or return to an earlier one.

## Get Oriented {#layout}

The list shows task names and statuses. As you move up or down, a preview shows a question, current step, or result summary. It appears on the right in a wide terminal and below the list in a narrow one. The bottom line shows shortcuts available in the current view.

On an empty list, press `Enter` to [choose a Loom](looms.md). Use `n` to browse Looms at any time in the list. When you have runs, use `↑` and `↓` to select one and `Enter` to open its details.

## Open a Specific Item {#target}

Each line below is a separate way to open the workspace. The named Loom must be installed. Substitute your own paths and `RUN_ID`.

```sh
intloom
intloom @intloom/hello-loom
intloom ./my-greeting/dist
intloom ./my-project
intloom RUN_ID
intloom --data-dir ./local-data
```

In order, these open Runs, an installed Loom, a local build, an existing project, one run's details, or a workspace using a different data directory. Opening a Loom by itself doesn't install or start it.

If a local path matches the package name, the path takes priority. To open the installed copy, press `n` in Runs and [select it from Looms](looms.md#find).

You can also write `intloom open TARGET`. For example, `intloom runs` lists recent tasks, while `intloom open ./runs` opens a project in a folder named `runs`. Use `intloom open --help` to see the accepted forms.

## Language and Exit {#language}

By default, the workspace uses Simplified Chinese in the Shanghai and Urumqi time zones and English elsewhere. Choose a language for one session with either command:

```sh
INTLOOM_CLI_LANG=zh-CN intloom
INTLOOM_CLI_LANG=en intloom
```

This affects interface text. Content from a Loom may use a different language. Press `Ctrl+C` to close the workspace. The local service continues managing submitted tasks. Unsubmitted session drafts are lost when you exit.

If you only see help, open the workspace in an interactive terminal. Next, learn [how to move between views](navigation.md).
