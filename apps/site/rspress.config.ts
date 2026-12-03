import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@rspress/core";
import { parseCatalog } from "./config/catalog.ts";
import { documentation, readingFiles, repository } from "./config/docs.ts";

import { cliRelease, homeCopy, subtitleText } from "./content/home.ts";

const site = fileURLToPath(new URL("./", import.meta.url));
const docs = documentation();
const catalogFile = resolve(site, "data/looms.yaml");
const manifestPackages = ["compiler", "loom-sdk"];

export default defineConfig({
  root: repository,
  outDir: resolve(site, "dist"),
  themeDir: resolve(site, "theme"),
  title: "Intloom",
  lang: "en",
  locales: [
    {
      lang: "en",
      label: "English",
      description: `${homeCopy.en.headline} ${subtitleText("en")}`,
    },
    {
      lang: "zh",
      label: "简体中文",
      description: `${homeCopy.zh.headline}${subtitleText("zh")}`,
    },
  ],
  icon: new URL("./assets/favicon.svg", import.meta.url).href,
  route: { exclude: ["**/*"], cleanUrls: true, localeRedirect: "never" },
  markdown: { link: { checkDeadLinks: { excludes: ["package.json"] } } },
  themeConfig: {
    darkMode: "force-dark",
    sidebar: Object.fromEntries(
      ["/docs/", "/examples/", "/packages/", "/apps/cli/"].map((prefix) => [
        prefix,
        docs.sidebar,
      ]),
    ),
  },
  builderConfig: {
    server: { host: "127.0.0.1", publicDir: false, htmlFallback: false },
    dev: {
      lazyCompilation: false,
      watchFiles: {
        paths: [
          ...readingFiles.map((pattern) => resolve(repository, pattern)),
          catalogFile,
        ],
        type: "restart",
        events: ["add", "unlink", "change"],
      },
    },
    output: {
      copy: manifestPackages.map((pkg) => ({
        from: resolve(repository, "packages", pkg, "package.json"),
        to: `packages/${pkg}/package.json`,
      })),
    },
    tools: {
      rspack: {
        module: {
          rules: [
            {
              test: /looms\.yaml$/,
              type: "json",
              parser: { parse: parseCatalog },
            },
          ],
        },
      },
    },
  },
  plugins: [
    {
      name: "site-pages",
      addPages() {
        const publicPages = ["en", "zh"].flatMap((lang) =>
          ["index", "looms"].map((name) => ({
            routePath:
              (lang === "zh" ? "/zh/" : "/") + (name === "index" ? "" : name),
            filepath: resolve(site, "pages", lang, `${name}.tsx`),
          })),
        );
        return [...publicPages, ...docs.pages];
      },
      modifySearchIndexData(pages) {
        const catalog = parseCatalog(readFileSync(catalogFile, "utf8"));
        for (const page of pages) {
          const lang = page.lang === "zh" ? "zh" : "en";
          const home = page.routePath === "/" || page.routePath === "/zh/";
          if (
            !home &&
            page.routePath !== "/looms" &&
            page.routePath !== "/zh/looms"
          )
            continue;
          const copy = homeCopy[lang];
          page.title = home
            ? "Intloom"
            : lang === "en"
              ? "Loom index"
              : "Loom 目录";
          const sections = home
            ? ([
                ["main", copy.headline, subtitleText(lang)],
                [
                  "principle",
                  copy.principleLabel,
                  `${copy.principleHeading.join(" ")} ${copy.principleNote}`,
                ],
                ["features", copy.featureHeading, copy.featureIntro],
                [
                  "example",
                  copy.example.title,
                  [
                    copy.example.intro,
                    ...copy.example.runs.map(
                      (run) => `${run.input} ${run.finding} ${run.result}`,
                    ),
                  ].join(" "),
                ],
                [
                  "cli",
                  copy.cliLabel,
                  `${copy.cliTitle} ${cliRelease} ${copy.cliInstall} ${copy.cliInstallNote} ${copy.cliStart} · intloom startup · ${copy.cliRun} ${copy.cliRunNote} ${copy.cliDevNote}`,
                ],
                ["client", "Intloom Studio", copy.studioIntro],
                [
                  "faq",
                  copy.faqTitle,
                  copy.faq
                    .map(({ question, answer }) => `${question} ${answer}`)
                    .join(" "),
                ],
              ] as const)
            : catalog.map(
                (item) =>
                  [
                    item.id,
                    item.title,
                    `${item.kind} ${item.summary[lang]}`,
                  ] as const,
              );
          page.content = "";
          page.toc = sections.map(([id, text, body]) => {
            const charIndex = page.content.length;
            page.content += `${text} ${body}\n`;
            return { id, text, depth: 2, charIndex };
          });
        }
      },
    },
  ],
});
