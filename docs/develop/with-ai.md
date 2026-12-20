# Developing a Loom with AI {#with-ai}

A coding assistant can turn your working method into a Loom. Start with what makes the result acceptable. Give the assistant version-specific authoring material to help it choose APIs, implement the work, and verify the outcome.

## Choose One Authoring Resource {#downloads}

Both English resources draw on the same [authoring contract](../loom-authoring/README.md) and [implementation status](../loom-authoring/references/status.md). Choose the one your assistant can use.

- <a href="/loom-authoring.md" download="loom-authoring.md">Download the single file, loom-authoring.md</a>. Attach it to a conversation or add it to the project context. Ask the assistant to read the implementation status first and consult the relevant sections.
- <a href="/loom-authoring.tar.gz" download="loom-authoring.tar.gz">Download the Loom Authoring Skill</a>. For coding tools that support Agent Skills, extract the archive and keep the whole `loom-authoring/` folder, including `SKILL.md` and its sibling `references/`. Install that folder in the skills location documented by your tool.

This Skill guides development. For domain knowledge supplied to a model while a Loom runs, see [Agent Skills](skills.md).

## Describe the Decisions That Matter {#request}

For meeting minutes, you might ask:

> Turn a set of meeting notes into minutes. Accept pasted text or one UTF-8 file. Identify decisions, owners, and deadlines. Label dates still under discussion as proposals. Review the draft independently and allow at most one revision. If issues remain, list the reasons and withhold the final file.
>
> Read the Loom Authoring material and check the installed versions first. Outline the inputs, acceptance criteria, and deliverables, then implement them with the available Intloom APIs. Test only with fictional material and scripted replies. Avoid live model calls, publication, and account changes.

Include a difficult passage and the decision you expect. For example, “Chen will reply by Wednesday. We'll set the deadline after that” must never become “Draft due Wednesday.” This expectation can become a test.

## Review the Assistant's Work {#verify}

1. Check whether `README.md` explains what users need and when they'll get a file.
2. Review `loom.yaml`, dependencies, and third-party code. Checks and builds also execute top-level module code.
3. Ask for the actual commands, inputs, results, and outstanding checks. Review type checks, simulated runs, live model quality, and independent installation separately.
4. Use the [testing guide](testing.md) to check empty sources, failed reviews, filename conflicts, and cancellation.

If this version lacks an API, revise the design or document the limitation. Avoid bypassing type checks, copying framework internals, or running a stale build to hide the gap.
