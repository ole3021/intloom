# Organizing Domain Knowledge in a Skill {#skills}

When several Agents need the same decision criteria, collect those criteria in a Skill. Each Agent keeps its own instructions and references the shared material. The writer and reviewer then have a common basis for deciding what counts as a decision.

## Write Down the Decision Rules {#write}

Meeting Notes uses `./skills/meeting-minutes` for analysis, writing, and review. For a smaller version, start with `SKILL.md` in that directory:

```md
---
name: meeting-minutes
description: Distinguish decisions, proposals and assigned actions in meeting notes.
---

# Meeting minutes

Keep proposals separate from confirmed decisions.
Record an owner or deadline only when the source supports it.
If Chen will confirm the date by Wednesday, Wednesday is the reply
deadline. The delivery date remains open.
```

The final rule spells out a likely mistake. Test the writer and reviewer against the same source. Does the writer keep the date open? Does the reviewer catch a reply deadline presented as a delivery date?

## Select It for the Agents That Need It {#select}

Add `skills: ["./skills/meeting-minutes"]` to the [Agent definition](agent.md#reviewer). Paths start at the package root. The directory name matches `name`. Run `intloom loom build` and inspect `dist/skills/meeting-minutes/SKILL.md`.

The Compiler includes Skills referenced by selected definitions. Kernel supplies the instructions from the body. Files in `references/` aren't automatically read into the model's context.

## Handle Longer References {#references}

Keep rules that always apply in the body. Store occasional details in reference files and use a purpose-built [Code tool](../reference/tools.md) to retrieve them. The private [Trip Planner](../../examples/trip-planner/README.md) development example reads different guidance depending on the pace of the trip.

A Skill doesn't execute scripts automatically or grant tool permissions. For metadata and packaging rules, see the [Skills reference](../reference/skills.md).
