import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type UserConfig } from "@rspress/core";
import { parseCatalog } from "./config/catalog.ts";
import { readCases } from "./config/cases.ts";
import { documentation, readingFiles, repository } from "./config/docs.ts";
import { skillAssets } from "./config/loom-develop.ts";
import { indexSitePages } from "./config/search.ts";
import { summarizeCase } from "./content/case-summary.ts";
import { homeCopy, subtitleText } from "./content/home.ts";

const site = fileURLToPath(new URL("./", import.meta.url));
const docs = documentation();
const zhDocs = documentation("zh");
const catalogFile = resolve(site, "data/looms.yaml");
const catalog = parseCatalog(readFileSync(catalogFile, "utf8"));
const casesDir = resolve(site, "data/cases");
const caseFiles = globSync("*.yaml", { cwd: casesDir })
  .sort()
  .map((file) => resolve(casesDir, file));
const studies = readCases(caseFiles, catalog);
const manifestPackages = ["compiler", "loom-sdk"];
// Rspress tracks document files, but custom page data also changes the search index URL.
const indexInputs = [
  catalogFile,
  ...caseFiles,
  resolve(site, "content/cases.ts"),
  resolve(site, "content/home.ts"),
  resolve(site, "content/catalog.ts"),
  resolve(repository, "apps/cli/package.json"),
  ...globSync("examples/*/package.json", { cwd: repository }).map((file) =>
    resolve(repository, file),
  ),
];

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
    sidebar: { ...docs.sidebar, ...zhDocs.sidebar },
  },
  builderConfig: {
    source: {
      define: {
        __CASE_SUMMARIES__: JSON.stringify(studies.map(summarizeCase)),
      },
    },
    resolve: {
      alias: { "@case-page": resolve(site, "src/cases/CasePage.tsx") },
    },
    server: {
      host: "127.0.0.1",
      publicDir: false,
      htmlFallback: process.env.NODE_ENV === "development" ? "index" : false,
    },
    performance: {
      buildCache: { buildDependencies: indexInputs },
    },
    dev: { lazyCompilation: false },
    plugins: [
      {
        name: "site-content-watch",
        setup(api) {
          api.modifyRsbuildConfig(
            (config: NonNullable<UserConfig["builderConfig"]>) => {
              // Rspress watches the entire repository by default. Watch the inputs to addPages instead.
              config.dev ??= {};
              config.dev.watchFiles = {
                paths: [
                  ...readingFiles.map((pattern) =>
                    resolve(repository, pattern),
                  ),
                  resolve(site, "i18n/zh/**/*.md"),
                  casesDir,
                  ...indexInputs,
                ],
                type: "restart",
                events: ["add", "unlink", "change"],
              };
            },
          );
        },
      },
    ],
    output: {
      copy: [
        { from: resolve(repository, "docs/diagrams"), to: "docs/diagrams" },
        {
          from: resolve(site, "i18n/zh/docs/diagrams"),
          to: "zh/docs/diagrams",
        },
        ...manifestPackages.flatMap((pkg) =>
          ["", "zh/"].map((prefix) => ({
            from: resolve(repository, "packages", pkg, "package.json"),
            to: `${prefix}packages/${pkg}/package.json`,
          })),
        ),
        ...skillAssets,
      ],
    },
    tools: {
      rspack: {
        module: {
          rules: [
            {
              test: /looms\.yaml$/,
              type: "json",
              parser: { parse: () => catalog },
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
        const publicPages = (["en", "zh"] as const).flatMap((lang) => {
          const prefix = lang === "zh" ? "/zh/" : "/";
          const pages = ["index", "looms", "cases"].map((name) => ({
            routePath: prefix + (name === "index" ? "" : name),
            filepath: resolve(site, "pages", lang, `${name}.tsx`),
          }));
          const cases = studies.map((study) => ({
            routePath: `${prefix}cases/${study.id}`,
            content: [
              "---",
              "pageType: custom",
              `title: ${JSON.stringify(study.title[lang])}`,
              `description: ${JSON.stringify(study.summary[lang])}`,
              "---",
              'import CasePage from "@case-page";',
              "",
              `<CasePage study={${JSON.stringify(study)}} />`,
            ].join("\n"),
          }));
          return [...pages, ...cases];
        });
        return [...publicPages, ...docs.pages, ...zhDocs.pages];
      },
      modifySearchIndexData(pages) {
        indexSitePages(pages, catalog, studies);
      },
    },
  ],
});
