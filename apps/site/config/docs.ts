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
  { en: "Documentation", zh: "使用指南", prefix: "docs/" },
  { en: "Loom authoring", zh: "编写 Loom", prefix: "docs/loom-authoring/" },
  { en: "Command line", zh: "命令行", prefix: "apps/cli/" },
  { en: "Maintenance", zh: "开发与维护", prefix: "docs/maintainers/" },
  { en: "Examples", zh: "示例", prefix: "examples/" },
  { en: "Framework packages", zh: "框架包", prefix: "packages/" },
];

// Both locales share the same source paths and route suffixes.
export function documentation(lang: "en" | "zh" = "en") {
  const prefix = lang === "zh" ? "/zh" : "";
  const base =
    lang === "zh" ? resolve(repository, "apps/site/i18n/zh") : repository;
  const sidebar = sections.map((section) => ({
    text: section[lang],
    items: [] as { text: string; link: string }[],
  }));
  const pages = globSync(readingFiles, { cwd: repository })
    .sort()
    .map((filename) => {
      const file = filename.replaceAll("\\", "/");
      const filepath = resolve(base, file);
      const routePath =
        prefix +
        (file === "docs/README.md"
          ? "/docs/"
          : `/${file.replace(/\.mdx?$/, "")}`);
      const title =
        readFileSync(filepath, "utf8")
          .match(/^# (.+)$/m)?.[1]
          ?.replace(/\s*\{#[^}]+\}$/, "") ?? file;
      const group = sections.findLastIndex(({ prefix }) =>
        file.startsWith(prefix),
      );
      sidebar[group]?.items.push({ text: title, link: routePath });
      return { filepath, routePath };
    });
  return { pages, sidebar };
}
