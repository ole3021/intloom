import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@rspress/core";
import { authoringDownloads } from "./config/authoring.ts";
import { parseCatalog } from "./config/catalog.ts";
import { documentation, readingFiles, repository } from "./config/docs.ts";
import { indexSitePages } from "./config/search.ts";
import { homeCopy, subtitleText } from "./content/home.ts";

const site = fileURLToPath(new URL("./", import.meta.url));
const docs = documentation();
const zhDocs = documentation("zh");
const catalogFile = resolve(site, "data/looms.yaml");
const manifestPackages = ["compiler", "loom-sdk"];
// Rspress tracks document files, but custom page data also changes the search index URL.
const indexInputs = [
  catalogFile,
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
    server: { host: "127.0.0.1", publicDir: false, htmlFallback: false },
    performance: {
      buildCache: { buildDependencies: indexInputs },
    },
    dev: {
      lazyCompilation: false,
      watchFiles: {
        paths: [
          ...readingFiles.map((pattern) => resolve(repository, pattern)),
          resolve(site, "i18n/zh/**/*.md"),
          ...indexInputs,
        ],
        type: "restart",
        events: ["add", "unlink", "change"],
      },
    },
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
        ...authoringDownloads,
      ],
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
        return [...publicPages, ...docs.pages, ...zhDocs.pages];
      },
      modifySearchIndexData(pages) {
        const catalog = parseCatalog(readFileSync(catalogFile, "utf8"));
        indexSitePages(pages, catalog);
      },
    },
  ],
});
