import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { parse } from "parse5";
import { parseCatalog } from "../config/catalog.ts";
import { documentation } from "../config/docs.ts";
import { helloCommand, homeCopy } from "../content/home.ts";

const dist = new URL("../dist/", import.meta.url);
const origin = "https://site.test";
const read = (path) => readFileSync(new URL(path, dist), "utf8");
const entries = parseCatalog(
  readFileSync(new URL("../data/looms.yaml", import.meta.url), "utf8"),
);
const pages = new Map();
for (const filename of globSync("**/*.html", { cwd: fileURLToPath(dist) })) {
  const path = `/${filename
    .replaceAll("\\", "/")
    .replace(/(?:^|\/)index\.html$/, "/")
    .replace(/^\//, "")
    .replace(/\.html$/, "")}`;
  const html = read(filename);
  const anchors = new Set();
  const urls = [];
  const sections = [];
  const currentLinks = [];
  const headerControls = [];
  const visit = (node, inHeader = false) => {
    const attrs = Object.fromEntries(
      (node.attrs ?? []).map((attr) => [attr.name, attr.value]),
    );
    if (attrs.id) anchors.add(attrs.id);
    if (node.tagName === "header" && attrs.class === "site-header")
      inHeader = true;
    if (inHeader && attrs["aria-current"]) currentLinks.push(attrs.href);
    if (inHeader && ["a", "button"].includes(node.tagName))
      headerControls.push({ tag: node.tagName, ...attrs });
    if (node.tagName === "section" && attrs.id) sections.push(attrs.id);
    for (const key of ["href", "src"]) if (attrs[key]) urls.push(attrs[key]);
    for (const child of node.childNodes ?? []) visit(child, inHeader);
  };
  visit(parse(html));
  pages.set(path, {
    html,
    anchors,
    urls,
    sections,
    currentLinks,
    headerControls,
  });
}

test("the shared header identifies the current section on direct entry", () => {
  for (const path of ["/", "/zh/"])
    assert.deepEqual(pages.get(path).currentLinks, [], path);
  for (const path of ["/looms", "/zh/looms"])
    assert.deepEqual(pages.get(path).currentLinks, [path], path);
  for (const { routePath } of documentation().pages)
    assert.deepEqual(pages.get(routePath).currentLinks, ["/docs/"], routePath);
});

test("the header offers the other language on bilingual pages", () => {
  for (const path of ["/", "/zh/", "/looms", "/zh/looms", "/docs/"]) {
    const controls = pages.get(path).headerControls;
    const language = controls.find((item) => item.class === "language-switch");
    assert.equal(language?.tag, "button", path);
    assert.equal("disabled" in language, path === "/docs/", path);
    const label =
      path === "/docs/"
        ? "Available in English only"
        : path.startsWith("/zh/")
          ? "切换到英文"
          : "Switch to Chinese";
    assert.equal(language["aria-label"], label, path);
    assert.ok(
      !controls.some((item) => item.href?.endsWith("#principle")),
      path,
    );
  }
});

test("both homepages preserve section order and mark the proposed CLI command", () => {
  for (const [lang, path] of [
    ["en", "/"],
    ["zh", "/zh/"],
  ]) {
    const page = pages.get(path);
    assert.ok(page, path);
    assert.deepEqual(page.sections, [
      "principle",
      "features",
      "example",
      "cli",
      "client",
      "faq",
    ]);
    for (const string of [
      homeCopy[lang].headline,
      homeCopy[lang].proposed,
      helloCommand,
    ])
      assert.ok(
        page.html.replace(/<!--.*?-->|<\/?em>/g, "").includes(string),
        string,
      );
    assert.ok(page.urls.includes(`${path}looms`));
    assert.ok(page.urls.includes("/docs/"));
  }
});

test("repository documents and YAML catalog entries are readable and searchable", () => {
  for (const { routePath } of documentation().pages)
    assert.ok(pages.has(routePath), routePath);
  for (const entry of entries) assert.ok(pages.has(entry.guide), entry.guide);
  for (const [lang, path] of [
    ["en", "/looms"],
    ["zh", "/zh/looms"],
  ]) {
    const page = pages.get(path);
    assert.ok(page, path);
    const [filename] = globSync(`static/search_index.${lang}.*.json`, {
      cwd: fileURLToPath(dist),
    });
    const index = JSON.parse(read(filename));
    const homePath = lang === "en" ? "/" : "/zh/";
    assert.deepEqual(
      index
        .find((item) => item.routePath === homePath)
        .toc.map((item) => item.id),
      ["main", ...pages.get(homePath).sections],
    );
    const catalog = index.find((item) => item.routePath === path);
    assert.deepEqual(
      catalog.toc.map((item) => item.id),
      entries.map((item) => item.id),
    );
    for (const entry of entries)
      assert.ok(page.anchors.has(entry.id), entry.id);
    if (lang === "en")
      assert.ok(
        index.find(
          (item) => item.routePath === "/docs/loom-authoring/references/status",
        )?.content.length,
      );
  }
});

test("rendered local links, page fragments and asset references resolve", () => {
  for (const [path, page] of pages) {
    for (const reference of page.urls) {
      const url = new URL(reference, origin + path);
      if (url.origin !== origin) continue;
      const pathname = decodeURIComponent(url.pathname);
      const target =
        pages.get(pathname.replace(/\.html$/, "")) ?? pages.get(`${pathname}/`);
      assert.ok(
        target || existsSync(new URL(`.${pathname}`, dist)),
        `${path} -> ${reference}`,
      );
      if (target && url.hash)
        assert.ok(
          target.anchors.has(decodeURIComponent(url.hash.slice(1))),
          `${path} -> ${reference}`,
        );
    }
  }
});
