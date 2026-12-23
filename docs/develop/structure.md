# Organizing a Loom Source Project {#structure}

A Loom can start in a single `main.ts`. Keep the entry, instructions, and dependency declarations at the package root. Split out logic when it needs independent tests, reuse across steps, or a different maintainer.

## Find the Entry First {#entry}

Open the [Meeting Notes source](https://github.com/ole3021/intloom/tree/main/examples/meeting-notes) and look for `entry: ./main.ts` in `loom.yaml`. Follow the imports from `main.ts` to locate the implementation of each step. Here are the main files:

```text
meeting-notes/
├── package.json
├── loom.yaml
├── README.md
├── main.ts
├── schemas/input.ts
├── agents/minutes.ts
├── codes/prepare.ts
├── codes/save-minutes.ts
├── skills/meeting-minutes/SKILL.md
├── src/minutes.ts
├── samples/
└── test/
```

In `samples/`, compare `action.txt`, which records assignments, with `agenda.txt`, which contains only an agenda. Then check how `agents/minutes.ts` asks the model to decide whether there is enough material for minutes.

Directory names help people find files. The entry and the definitions it references determine what runs. Adding a file to `agents/` doesn't automatically include that Agent.

## Group Files by What Changes Together {#changes}

| Change | Start with | Also check |
| --- | --- | --- |
| Accept a new input form | `schemas/input.ts` | Workspace hints, `prepare`, and user instructions |
| Add a review criterion | `skills/meeting-minutes/SKILL.md` | Reviewer instructions and issue shape in `agents/minutes.ts` |
| Change what follows revision | `main.ts` | Reachable inputs and possible endings |
| Change title or filename rules | `src/minutes.ts` | Conflict handling in `codes/save-minutes.ts` and file tests |

Write `README.md` for users. Explain suitable material, privacy requirements, and deliverables. Keep development commands, test evidence, and internal trade-offs in maintainer notes.

## Match Source to Deliverables {#package}

Use `.ts` or `.mts` for local implementations. Connect modules with relative imports. List ordinary templates needed at runtime in [loom.yaml](../reference/loom-yaml.md#resources). Selected [Skills](../reference/skills.md) are packaged with their Agents.

Check the contents of `dist/` after building. Keep old build files out of your source imports. See [package.json](../reference/package.md) for runtime and declaration dependencies.
