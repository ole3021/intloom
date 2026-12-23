# Developing a Loom with AI {#with-ai}

`loom-develop` is the official Intloom Skill for coding agents. It guides an agent through choosing an entry, writing the package, building it and checking a real result. You can use it online or install it in your coding tool.

## Start with a Link {#online}

If your agent can read URLs, give it this request:

> Read https://intloom.ai/SKILL.md and create a Loom that greets a person by name. Use “world” when the name is blank. Build it locally and verify both cases without a model.

The [English entry](https://intloom.ai/SKILL.md) links to individual references. The agent should read [implementation status](../../skills/loom-develop/references/status.md) first and fetch the relevant pages. No Skill installation is required. Running the example requires the [development tools](setup.md).

## Install loom-develop {#install}

In your working directory, choose one source. To select this Skill explicitly from the website, run:

```sh
npx skills add intloom.ai --skill loom-develop
```

To install the same directory from GitHub, run:

```sh
npx skills add ole3021/intloom --skill loom-develop
```

Choose your coding tool and installation scope when prompted. You can also run `npx skills add ole3021/intloom` and select `loom-develop` if prompted. For manual installation, <a href="/skills/loom-develop.tar.gz" download="loom-develop.tar.gz">download the archive</a> and extract it into a directory called `loom-develop` under your tool’s skills directory. Keep `SKILL.md` and `references/` side by side.

After the tool loads the Skill, ask:

> Use loom-develop to build a Loom that greets a person by name. Test it with “Ada” and an empty name.

The [development Skill](../../skills/loom-develop/SKILL.md) guides your coding agent. For instructions that a model reads while a Loom runs, see [Agent Skills](skills.md).

## Describe the Decisions That Matter {#request}

For meeting minutes, you might ask:

> Use loom-develop to create a Loom that turns a transcript into minutes. Accept pasted text or one UTF-8 file. Identify decisions, owners, and deadlines. Label dates still under discussion as proposals. Review the draft independently and allow at most one revision. If issues remain, list the reasons and withhold the final file.
>
> Check the installed versions first. Outline the inputs, acceptance criteria, and deliverables, then implement them with the available Intloom APIs. Test only with fictional material and scripted replies. Avoid live model calls, publication, and account changes.

Include a difficult passage and the decision you expect. For example, “Chen will reply by Wednesday. We'll set the deadline after that” must never become “Draft due Wednesday.” This expectation can become a test.

## Review the Assistant's Work {#verify}

1. Check whether `README.md` explains what users need and when they'll get a file.
2. Review `loom.yaml`, dependencies, and third-party code. Checks and builds also execute top-level module code.
3. Ask for the actual commands, inputs, results, and outstanding checks. Review type checks, simulated runs, live model quality, and independent installation separately.
4. Use the [testing guide](testing.md) to check empty sources, failed reviews, filename conflicts, and cancellation.

If this version lacks an API, revise the design or document the limitation. Avoid bypassing type checks, copying framework internals, or running a stale build to hide the gap.
