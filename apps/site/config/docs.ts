import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const repository = fileURLToPath(new URL("../../../", import.meta.url));
export const readingFiles = [
  "docs/**/*.{md,mdx}",
  "examples/*/README.md",
  "packages/*/README.md",
  "apps/cli/README.md",
];

const sections = [
  { title: "Documentation", prefix: "docs/" },
  { title: "Loom authoring", prefix: "docs/loom-authoring/" },
  { title: "Command line", prefix: "apps/cli/" },
  { title: "Maintenance", prefix: "docs/maintainers/" },
  { title: "Examples", prefix: "examples/" },
  { title: "Framework packages", prefix: "packages/" },
];

// Routes mirror repository paths so Rspress can resolve the original relative links.
export function documentation() {
  const sidebar = sections.map(({ title }) => ({
    text: title,
    items: [] as { text: string; link: string }[],
  }));
  const pages = globSync(readingFiles, { cwd: repository })
    .sort()
    .map((filename) => {
      const file = filename.replaceAll("\\", "/");
      const filepath = resolve(repository, file);
      const routePath =
        file === "docs/README.md"
          ? "/docs/"
          : `/${file.replace(/\.mdx?$/, "")}`;
      const title =
        readFileSync(filepath, "utf8").match(/^# (.+)$/m)?.[1] ?? file;
      const group = sections.findLastIndex(({ prefix }) =>
        file.startsWith(prefix),
      );
      sidebar[group]?.items.push({ text: title, link: routePath });
      return { filepath, routePath };
    });
  return { pages, sidebar };
}
