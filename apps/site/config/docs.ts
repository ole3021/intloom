import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { SidebarItem } from "@rspress/core";
import { outline } from "./outline.ts";

export const repository = fileURLToPath(new URL("../../../", import.meta.url));
export const skillDirectory = "skills/loom-develop";
export const readingFiles = [
  "docs/**/*.{md,mdx}",
  `${skillDirectory}/**/*.md`,
  "examples/*/README.md",
  "packages/*/README.md",
  "apps/cli/README.md",
];

const supplements = [
  { en: "loom-develop", zh: "loom-develop", prefix: `${skillDirectory}/` },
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
  const sources = supplements.map((section) => ({
    text: section[lang],
    items: [] as SidebarItem[],
  }));
  const articles = new Map<string, SidebarItem>();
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
      const group = supplements.findIndex(({ prefix }) =>
        file.startsWith(prefix),
      );
      const item = { text: title.replaceAll("`", ""), link: routePath };
      const source = sources[group];
      if (source) source.items.push(item);
      else articles.set(file, item);
      return { filepath, routePath };
    });

  const chapters = outline.map(([en, zh, entries]) => ({
    text: lang === "zh" ? zh : en,
    items: entries.map((entry) => {
      const path = typeof entry === "string" ? entry : entry.topicStart;
      const file = `docs/${path}.md`;
      const page = articles.get(file);
      if (!page) throw new Error(`Missing or duplicate article: ${file}`);
      articles.delete(file);
      if (typeof entry !== "string") page.context = "topic-start";
      return page;
    }),
  }));
  const sidebar = {
    [`${prefix}/docs/`]: chapters,
    ...Object.fromEntries(
      supplements.map((section) => [`${prefix}/${section.prefix}`, sources]),
    ),
  };
  if (articles.size)
    throw new Error(`Missing from outline: ${[...articles.keys()]}`);
  return { pages, sidebar };
}
