# Skills: Directory Format and Loading {#skills}

An Agent selects one or more package-relative directories through `skills`. Each directory follows the [Agent Skills format](https://agentskills.io/specification) and contains a regular file named exactly `SKILL.md`.

```ts
import { agent } from "@intloom/loom-sdk";

export default agent({
  instructions: "Extract decisions and actions from the meeting.",
  skills: ["./skills/meeting-minutes"],
});
```

For this entry, create `skills/meeting-minutes/SKILL.md` as shown in the [developer guide](../develop/skills.md#write). The path starts at the Loom root even if the Agent module lives in a subdirectory.

## SKILL.md Metadata {#metadata}

Start on the first line with `---`, write YAML, and close with another `---` line. The remainder is the instruction body. Metadata accepts these fields:

| Field | Constraint |
| --- | --- |
| `name` | Required, 1–64 characters, matching the directory name. Lowercase letters and digits with single internal hyphens |
| `description` | Required, 1–1024 characters after trimming |
| `license?` | String |
| `compatibility?` | String of 1–500 characters |
| `metadata?` | Map of strings to strings |
| `allowed-tools?` | String. It grants no execution permissions |

Unknown metadata fields, duplicate names in one Agent, symbolic links, and paths outside the package are rejected. Different Agents can reference the same directory.

## Build and Runtime {#loading}

Compiler includes the selected directory and eligible contents, such as `references/` and `assets/`. Ordinary [resource restrictions](loom-yaml.md#resources) apply. Kernel reads each selected body in declaration order, strips the metadata, and appends it after the Agent instructions.

Other files aren't automatically sent to the model. No script runs just because the Skill includes it. A [Code tool](tools.md) can select and read a packaged reference on demand. The [Loom Authoring Skill](../develop/with-ai.md#downloads) serves coding assistants during development and needn't ship with your Loom.
