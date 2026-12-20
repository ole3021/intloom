import type { CompilerIssue } from "../contracts.ts";
import { readFile, readdir, realpath } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import {
  type SkillMetadata,
  skillMetadataSchema,
} from "@intloom/loom-sdk/framework";
import { parseDocument } from "yaml";
import type { Inspection } from "../components/inspect.ts";
import { schemaDiagnostics } from "../project/read.ts";
import { isWithin, packagePath } from "../project/resolve.ts";

export async function collectSkills(
  root: string,
  groups: Inspection["skillGroups"],
  diagnostics: CompilerIssue[],
): Promise<{ path: string; metadata: SkillMetadata }[]> {
  const skills = new Map<string, { path: string; metadata: SkillMetadata }>();
  for (const group of groups) {
    const names = new Set<string>();
    for (const path of group.paths) {
      const directory = resolve(root, path);
      const file = join(directory, "SKILL.md");
      try {
        let skill = skills.get(directory);
        if (!skill) {
          if (
            !isWithin(root, directory) ||
            (await realpath(directory)) !== directory ||
            !(await readdir(directory, { withFileTypes: true })).some(
              (entry) => entry.name === "SKILL.md" && entry.isFile(),
            )
          )
            throw new Error(
              "Expected a Skill directory inside the Loom with a regular file named SKILL.md",
            );
          const text = await readFile(file, "utf8");
          const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
          if (!match)
            throw new Error(
              "SKILL.md must start with YAML frontmatter between --- lines",
            );
          const document = parseDocument(match[1] ?? "");
          if (document.errors.length)
            throw new Error(
              document.errors.map((error) => error.message).join("\n"),
            );
          const metadata = skillMetadataSchema.safeParse(document.toJS());
          if (!metadata.success) {
            diagnostics.push(...schemaDiagnostics(metadata.error, file));
            continue;
          }
          if (metadata.data.name !== basename(directory))
            throw new Error("Skill name must match its directory name");
          skill = {
            path: `./${packagePath(relative(root, directory))}`,
            metadata: metadata.data,
          };
          skills.set(directory, skill);
        }
        if (names.has(skill.metadata.name))
          diagnostics.push({
            code: "DUPLICATE_SKILL",
            file: group.file,
            message: `Agent has duplicate Skill name '${skill.metadata.name}'`,
          });
        names.add(skill.metadata.name);
      } catch (error) {
        diagnostics.push({
          code: "INVALID_SKILL",
          file,
          message: error instanceof Error ? error.message : String(error),
          suggestion:
            "Check the selected Skill directory, the exact name SKILL.md and its YAML frontmatter. Use regular files without symbolic links.",
        });
      }
    }
  }
  return [...skills.values()];
}
