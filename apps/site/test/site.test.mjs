import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { parse } from "parse5";
import { parseCatalog } from "../config/catalog.ts";
import { readCases } from "../config/cases.ts";
import { summarizeCase } from "../content/case-summary.ts";
import { showCaseLinks } from "../content/cases.ts";
import { documentation } from "../config/docs.ts";
import { catalogCopy, modelLabel } from "../content/catalog.ts";
import {
  cliRelease,
  cliExample,
  helloCommand,
  homeCopy,
  installTools,
  skillCommand,
  subtitleText,
} from "../content/home.ts";
import { diagrams } from "../diagrams/generate.ts";
import cli from "../../cli/package.json" with { type: "json" };
const dist = new URL("../dist/", import.meta.url);
const origin = "https://site.test";
const read = (path) => readFileSync(new URL(path, dist), "utf8");
const entries = parseCatalog(
  readFileSync(new URL("../data/looms.yaml", import.meta.url), "utf8"),
);
const casesDir = fileURLToPath(new URL("../data/cases/", import.meta.url));
const studies = readCases(
  globSync("*.yaml", { cwd: casesDir })
    .sort()
    .map((file) => join(casesDir, file)),
  entries,
);
const locales = [
  ["en", "/"],
  ["zh", "/zh/"],
];
const pages = new Map();
for (const filename of globSync("**/*.html", { cwd: fileURLToPath(dist) })) {
  const path = `/${filename
    .replaceAll("\\", "/")
    .replace(/(?:^|\/)index\.html$/, "/")
    .replace(/^\//, "")
    .replace(/\.html$/, "")}`;
  const html = read(filename);
  const headings = [];
  let mainText = "";
  const anchors = new Map();
  const commands = [];
  const urls = [];
  const links = [];
  const articleLinks = [];
  const codeByHeading = new Map();
  const sections = [];
  const currentLinks = [];
  const headerControls = [];
  const sidebar = [];
  const selected = [];
  const neighbors = [];
  const structure = [];
  const visit = (node, inHeader = false, inArticle = false) => {
    const attrs = Object.fromEntries(
      (node.attrs ?? []).map((attr) => [attr.name, attr.value]),
    );
    if (node.tagName === "header" && attrs.class === "site-header")
      inHeader = true;
    if (attrs.class?.split(" ").includes("rspress-doc")) inArticle = true;
    if (inHeader && attrs["aria-current"]) currentLinks.push(attrs.href);
    if (inHeader && ["a", "button"].includes(node.tagName))
      headerControls.push({ tag: node.tagName, ...attrs });
    if (node.tagName === "section" && attrs.id) sections.push(attrs.id);
    if (node.tagName === "a" && attrs.href) {
      links.push(attrs.href);
      if (inArticle) articleLinks.push(attrs.href.split("#")[0]);
      if (attrs.class?.includes("rp-sidebar-item")) {
        sidebar.push(attrs.href);
        if (attrs["aria-current"] === "page") selected.push(attrs.href);
      }
      if (attrs.class?.includes("rp-prev-next-page__item"))
        neighbors.push(attrs.href);
    }
    if (
      inArticle &&
      /^(h[1-6]|p|blockquote|ul|ol|li|pre|table|tr|td|th|figure)$/.test(
        node.tagName,
      )
    )
      structure.push(node.tagName);
    if (attrs.id && /^h[1-6]$/.test(node.tagName)) headings.push(attrs.id);
    for (const key of ["href", "src"]) if (attrs[key]) urls.push(attrs[key]);
    if (inArticle && node.tagName === "source" && attrs.srcset)
      urls.push(attrs.srcset);
    const text =
      node.nodeName === "#text"
        ? node.value
        : (node.childNodes ?? [])
            .map((child) => visit(child, inHeader, inArticle))
            .join("");
    if (
      inArticle &&
      node.tagName === "code" &&
      node.parentNode.tagName !== "pre"
    ) {
      const heading = headings.at(-1);
      if (!codeByHeading.has(heading)) codeByHeading.set(heading, new Set());
      codeByHeading.get(heading).add(text);
    }
    if (node.tagName === "main") mainText = text;
    if (attrs.id) anchors.set(attrs.id, text);
    if (
      node.tagName === "code" &&
      node.parentNode.attrs.some(
        ({ name, value }) =>
          name === "class" && value.split(" ").includes("command"),
      )
    )
      commands.push(text);
    return text;
  };
  visit(parse(html));
  pages.set(path, {
    headings,
    mainText,
    commands,
    anchors,
    urls,
    links,
    articleLinks,
    codeByHeading,
    sections,
    currentLinks,
    headerControls,
    sidebar,
    selected,
    neighbors,
    structure,
  });
}

function articles(group) {
  return group.items.map((item) => {
    assert.ok(item.link && !("items" in item), `${group.text}: ${item.text}`);
    return item.link;
  });
}

test("each of the eight chapters links directly to its articles in reading order", () => {
  for (const [lang, home] of locales) {
    const { sidebar } = documentation(lang);
    const chapters = sidebar[`${home}docs/`];
    const paths = chapters.flatMap(articles);
    assert.deepEqual(
      chapters.map((chapter) => chapter.items.length),
      [3, 5, 8, 11, 31, 18, 30, 8],
    );
    const articlesInOutline = new Set(paths);
    assert.equal(articlesInOutline.size, paths.length);
    assert.equal(paths[0], `${home}docs/`);
    const reachable = new Set([paths[0]]);
    for (const path of reachable)
      for (const target of pages.get(path).articleLinks)
        if (articlesInOutline.has(target)) reachable.add(target);
    assert.deepEqual(reachable, articlesInOutline, `${home}docs/ body links`);
    for (const [i, path] of paths.entries()) {
      const page = pages.get(path);
      assert.deepEqual(page.sidebar, paths, path);
      assert.deepEqual(page.selected, [path], path);
      assert.deepEqual(
        page.neighbors,
        [paths[i - 1], paths[i + 1]].filter(Boolean),
        path,
      );
      assert.equal(
        page.structure.filter((tag) => tag === "h1").length,
        1,
        path,
      );
      assert.equal(new Set(page.headings).size, page.headings.length, path);
      if (path.includes("/internals/"))
        assert.ok(page.structure.includes("figure"), path);
    }
    const supplements = sidebar[`${home}examples/`].flatMap(articles);
    for (const path of supplements) {
      assert.ok(!paths.includes(path), path);
      assert.deepEqual(pages.get(path).sidebar, supplements, path);
      assert.deepEqual(pages.get(path).selected, [path], path);
    }
  }
});

test("the shared header identifies the current section on direct entry", () => {
  for (const path of ["/", "/zh/"])
    assert.deepEqual(pages.get(path).currentLinks, [], path);
  for (const path of ["/looms", "/zh/looms"])
    assert.deepEqual(pages.get(path).currentLinks, [path], path);
  for (const [lang, home] of locales)
    for (const { routePath } of documentation(lang).pages)
      assert.deepEqual(
        pages.get(routePath).currentLinks,
        [`${home}docs/`],
        routePath,
      );
});

test("all public routes offer the other language", () => {
  for (const [path, { headerControls }] of pages) {
    if (path === "/404") continue;
    const language = headerControls.find(
      (item) => item.class === "language-switch",
    );
    assert.equal(language?.tag, "button", path);
    assert.ok(!("disabled" in language), path);
    assert.equal(
      language["aria-label"],
      path.startsWith("/zh/") ? "切换到英文" : "Switch to Chinese",
      path,
    );
  }
});

test("both homepages separate four Intloom principles from six Loom capabilities", () => {
  for (const [lang, path] of locales) {
    const page = pages.get(path);
    const copy = homeCopy[lang];
    assert.deepEqual(page.sections, [
      "principle",
      "features",
      "cli",
      "client",
      "loom-develop",
      "faq",
    ]);
    assert.equal(
      page.anchors.get("hero-heading"),
      copy.headline + (lang === "en" ? " " : "") + subtitleText(lang),
    );
    assert.equal(copy.signature.length, 2);
    assert.equal(copy.ticker.length, 8);
    for (const text of [
      copy.availability,
      copy.heroHint,
      ...copy.signature,
      copy.ticker.join(" "),
    ])
      assert.ok(page.anchors.get("main").includes(text), text);
    assert.equal(copy.principleHeading.length, 2);
    assert.ok(
      page.anchors.get("principle").includes(`04 / ${copy.principleMeta}`),
    );
    assert.ok(
      page.anchors.get("features").includes(`06 / ${copy.featuresMeta}`),
    );
    assert.ok(
      page.anchors
        .get("cli")
        .startsWith(`03 /${copy.cliLabel.toUpperCase()}CLI ${cliRelease}`),
    );
    assert.ok(
      page.anchors.get("client").startsWith(`04 /${copy.studio.label}APP`),
    );
    assert.deepEqual(
      copy.principles.map((item) => item.label),
      lang === "zh"
        ? ["简单使用", "模型独立", "可控执行", "成果导向"]
        : [
            "Simplicity",
            "Model Agnostic",
            "Governed Execution",
            "Outcome First",
          ],
    );
    assert.equal(copy.principles[2].id, "feature-history");
    assert.ok(page.anchors.get("principle").includes(copy.principleNote));
    for (const { id, label, body } of copy.principles) {
      const text = page.anchors.get(id);
      assert.ok(text.includes(label) && text.includes(body), id);
    }
    assert.deepEqual(
      copy.features.map((f) => f.id),
      [
        "feature-expertise",
        "feature-composition",
        "feature-input",
        "feature-rules",
        "feature-review",
        "feature-reuse",
      ],
    );
    for (const [index, feature] of copy.features.entries()) {
      const { id, label, title, body, benefit } = feature;
      const term = homeCopy.en.features[index].label;
      const caption = lang === "zh" ? `${label} · ${term}` : label;
      assert.equal(page.anchors.get(id), label);
      const panel = page.anchors.get(`${id}-panel`);
      assert.ok(panel.includes(`0${index + 1} / ${caption}`), id);
      for (const text of [title.join(""), body, benefit])
        assert.ok(panel.includes(text), id);
    }
    assert.equal(page.anchors.get("relationship"), copy.relationship.join(" "));
    const faq = page.anchors.get("faq");
    assert.ok(faq.startsWith(`06 /${copy.faqLabel}FAQ`));
    assert.equal(page.anchors.get("faq-title"), copy.faqHeading.join(" "));
    assert.ok(faq.includes(copy.faqIntro));
    assert.ok(faq.includes(copy.faqGuide));
    assert.ok(page.urls.includes(`${path}docs/develop/first-loom`));
    for (const { id, question, answer } of copy.faq) {
      const text = page.anchors.get(id);
      for (const paragraph of [question, ...answer])
        assert.ok(text.includes(paragraph), id);
    }
    for (const { title } of entries) assert.ok(!faq.includes(title), title);
    const studio = page.anchors.get("client");
    for (const text of [
      copy.studio.status,
      copy.studio.lead,
      copy.studio.intro,
    ])
      assert.ok(studio.includes(text), text);
    assert.doesNotMatch(studio, /敬请期待|stay tuned|meeting notes|会议纪要/i);
  }
});

test("homepages separate Hello Loom, CLI installation and the coding agent Skill", () => {
  const hello = entries.find((entry) => entry.id === "hello-loom");
  assert.equal(hello.packageName, "@intloom/hello-loom");
  assert.deepEqual(
    entries.filter((item) => !item.source).map((item) => item.packageName),
    ["@intloom/hello-loom", "@intloom/meeting-notes"],
  );
  assert.equal(hello.requiresModel, false);
  assert.equal(helloCommand, `npx intloom run ${hello.packageName}`);
  assert.equal(cliRelease, cli.version);
  assert.equal(skillCommand, "npx skills add intloom.ai");
  for (const [lang, path] of locales) {
    const page = pages.get(path);
    assert.deepEqual(page.commands, [
      helloCommand,
      "npm install -g intloom",
      skillCommand,
    ]);
    const develop = page.anchors.get("loom-develop");
    const copy = homeCopy[lang];
    for (const text of [
      copy.develop.label,
      copy.develop.title.join(""),
      copy.develop.intro,
      copy.develop.guide,
      copy.develop.chat,
      copy.develop.hint,
      copy.develop.prompt.join(" "),
      copy.develop.editable,
      copy.develop.copy,
    ])
      assert.ok(develop.includes(text), text);
    assert.ok(page.urls.includes(`${path}docs/develop/with-ai`));
    const cli = page.anchors.get("cli");
    for (const note of [
      copy.cliTitle,
      copy.cliIntro,
      copy.cliInstallNote,
      copy.cliModes.interactive,
      copy.cliModes.command,
      copy.cliRunGuide,
      copy.cliPreview.interactive,
      copy.cliPreview.command,
      copy.cliPreview.note,
      copy.cliPreview.shellNote,
      cliExample.name,
      cliExample.run.join(" "),
      cliExample.input,
      copy.cliPreview.output,
      ...copy.cliPreview.highlights,
    ])
      assert.ok(cli.includes(note), note);
    assert.doesNotMatch(
      cli,
      /hello[- ]loom|npx |intloom-dev|json|\bjq\b|--work-dir/i,
    );
    assert.doesNotMatch(cli, /intloom result/);
    assert.ok(page.urls.includes(`${path}docs/cli/overview`));
  }
});

test("only the development guide specifies the Skill in the website install command", () => {
  for (const [path, { mainText }] of pages) {
    const guide = path.endsWith("/docs/develop/with-ai");
    assert.equal(
      mainText.includes(`${skillCommand} --skill loom-develop`),
      guide,
      path,
    );
    if (guide) {
      assert.ok(
        mainText.includes(
          "npx skills add ole3021/intloom --skill loom-develop",
        ),
      );
      assert.ok(mainText.includes("https://intloom.ai/SKILL.md"));
    }
  }
});

function indexedSections(index, path, ids) {
  const { toc, content } = index.find((item) => item.routePath === path);
  assert.deepEqual(
    toc.map((section) => section.id),
    ids,
    path,
  );
  return new Map(
    toc.map(({ id, text, charIndex }, i) => {
      assert.ok(pages.get(path).anchors.has(id), `${path}#${id}`);
      const body = content.slice(charIndex, toc[i + 1]?.charIndex);
      assert.ok(body.startsWith(text), `${path}#${id}`);
      return [id, body];
    }),
  );
}

test("the search index targets individual features, FAQs and Loom inputs and outputs", () => {
  const scripts = globSync("static/js/**/*.js", {
    cwd: fileURLToPath(dist),
  }).map(read);
  for (const [lang, path] of locales) {
    const files = globSync(`static/search_index.${lang}.*.json`, {
      cwd: fileURLToPath(dist),
    });
    assert.equal(files.length, 1, lang);
    const [filename] = files;
    const hash = filename.split(".").at(-2);
    assert.ok(
      scripts.some((script) => script.includes(hash)),
      `The client does not reference the current index ${filename}`,
    );
    const index = JSON.parse(read(filename));
    for (const { title, content, routePath } of index) {
      assert.doesNotMatch(`${title} ${content}`, /\bIntLoom\b/, routePath);
    }
    const copy = homeCopy[lang];
    const home = indexedSections(index, path, [
      "main",
      "principle",
      "features",
      ...copy.features.map((f) => f.id),
      "relationship",
      "cli",
      "client",
      "loom-develop",
      "faq",
      "faq-output",
      "faq-assistant",
      "faq-reliability",
      "faq-skill",
      "faq-when",
      "faq-author",
    ]);
    for (const text of [
      copy.availability,
      subtitleText(lang),
      copy.heroHint,
      helloCommand,
      copy.signature.join(" "),
      copy.ticker.join(" "),
    ])
      assert.ok(home.get("main").includes(text), text);
    for (const text of [
      copy.principleMeta,
      ...copy.principleHeading,
      copy.principleNote,
      ...copy.principles.flatMap(({ label, body }) => [label, body]),
    ])
      assert.ok(home.get("principle").includes(text), text);
    assert.ok(home.get("features").includes(copy.featuresMeta));
    assert.ok(home.get("features").includes(copy.featureIntro));
    assert.ok(home.get("relationship").includes(copy.relationship.join(" ")));
    for (const text of [
      cliExample.run.join(" "),
      copy.cliModes.interactive,
      copy.cliModes.command,
    ])
      assert.ok(home.get("cli").includes(text), text);
    assert.ok(!home.get("cli").includes(helloCommand));
    for (const text of [
      skillCommand,
      copy.develop.label,
      copy.develop.hint,
      copy.develop.prompt.join(" "),
    ])
      assert.ok(home.get("loom-develop").includes(text), text);
    for (const text of [
      copy.studio.lead,
      copy.studio.intro,
      copy.studio.status,
    ])
      assert.ok(home.get("client").includes(text), text);
    for (const { install } of installTools)
      assert.ok(home.get("cli").includes(install), install);
    for (const { id, label, title, body, benefit } of copy.features)
      for (const text of [label, title.join(""), body, benefit])
        assert.ok(home.get(id).includes(text), id);
    for (const text of [copy.faqLabel, copy.faqIntro, copy.faqGuide])
      assert.ok(home.get("faq").includes(text), text);
    for (const { id, answer } of copy.faq)
      assert.ok(home.get(id).includes(answer.join(" ")), id);

    const catalogPath = `${path}looms`;
    const list = pages.get(catalogPath);
    assert.ok(list.anchors.get("main").includes(catalogCopy[lang].packages));
    const catalog = indexedSections(
      index,
      catalogPath,
      entries.map(({ id }) => id),
    );
    for (const entry of entries) {
      const model = modelLabel(entry, lang);
      const row = list.anchors.get(entry.id);
      assert.ok(row.includes(entry.packageName), entry.id);
      assert.ok(row.includes(model), entry.id);
      for (const term of [
        entry.input[lang],
        entry.output[lang],
        model,
        entry.packageName,
        ...entry.components,
      ])
        assert.ok(catalog.get(entry.id).includes(term), `${entry.id} ${term}`);
    }
    assert.ok(catalog.get("hello-loom").includes("@intloom/hello-loom"));
    const docs = documentation(lang);
    for (const { routePath } of docs.pages) {
      const entry = index.find((item) => item.routePath === routePath);
      assert.ok(entry?.content, routePath);
      assert.doesNotMatch(entry.content, / \{#[\w-]+\}$/m, routePath);
    }
    for (const route of docs.sidebar[`${path}docs/`].flatMap(articles))
      indexedSections(index, route, pages.get(route).headings.slice(1));
  }
});

test("the header, catalog and site search respect case visibility", () => {
  for (const [path, { headerControls, links }] of pages) {
    if (path === "/404") continue;
    const cases = path.startsWith("/zh/") ? "/zh/cases" : "/cases";
    assert.equal(
      headerControls.some(({ href }) => href === cases),
      showCaseLinks,
      path,
    );
    if (!showCaseLinks && !path.startsWith(cases))
      for (const href of links)
        assert.doesNotMatch(href, /^\/(zh\/)?cases\b/, path);
  }
  for (const [lang, prefix] of locales) {
    const listPath = `${prefix}cases`;
    const catalog = pages.get(`${prefix}looms`);
    for (const { id } of entries) {
      const count = studies.filter((study) => study.loomId === id).length;
      if (count)
        assert.equal(
          catalog.anchors.get(id).includes(catalogCopy[lang].count(count)),
          showCaseLinks,
          id,
        );
    }
    const [file] = globSync(`static/search_index.${lang}.*.json`, {
      cwd: fileURLToPath(dist),
    });
    const index = JSON.parse(read(file));
    if (!showCaseLinks) {
      for (const { routePath } of index)
        assert.doesNotMatch(routePath, /^\/(zh\/)?cases\b/);
      continue;
    }
    indexedSections(
      index,
      listPath,
      studies.map((s) => s.id),
    );
    for (const study of studies) {
      const steps = study.scenarios.flatMap((s) => s.stages);
      const sections = indexedSections(index, `${listPath}/${study.id}`, [
        "start",
        ...study.scenarios.map((s) => `start--${s.id}`),
        "method",
        ...steps.map((r) => r.id),
        "findings",
        ...study.scenarios.flatMap((s) =>
          s.conclusion.map((_, i) => `criteria--${s.id}--${i}`),
        ),
      ]);
      for (const step of steps)
        assert.ok(sections.get(step.id).includes(step.input[lang]), step.id);
    }
  }
});

test("both case indexes, articles and Loom links remain available by URL", () => {
  assert.ok(studies.length);
  for (const [lang, prefix] of locales) {
    const listPath = `${prefix}cases`;
    const list = pages.get(listPath);
    const currentLinks = showCaseLinks ? [listPath] : [];
    assert.deepEqual(list.currentLinks, currentLinks);
    for (const study of studies) {
      const path = `${listPath}/${study.id}`;
      const page = pages.get(path);
      assert.deepEqual(page.currentLinks, currentLinks);
      assert.ok(list.anchors.get(study.id).includes(study.title[lang]));
      assert.ok(list.links.includes(path));
      assert.ok(page.mainText.includes(study.title[lang]));
      assert.ok(page.mainText.includes(study.closingTitle[lang]));
      assert.ok(page.links.includes(`${prefix}looms?tab=use#${study.loomId}`));
      const { featured, featuredStage } = summarizeCase(study);
      if (featured) {
        for (const text of [list.mainText, page.mainText])
          assert.ok(text.includes(featured.label[lang]));
        if (featuredStage)
          assert.ok(list.links.includes(`${path}#${featuredStage}`));
      }
    }
  }
});

test("translated articles and supplements preserve structure, code and links", () => {
  const sources = new Map(
    documentation("zh").pages.map((page) => [page.routePath, page.filepath]),
  );
  for (const { routePath, filepath } of documentation().pages) {
    const en = pages.get(routePath);
    const zh = pages.get(`/zh${routePath}`);
    assert.deepEqual(zh.headings, en.headings, routePath);
    assert.deepEqual(zh.structure, en.structure, routePath);
    assert.deepEqual(zh.codeByHeading, en.codeByHeading, routePath);
    assert.deepEqual(
      zh.links.map((href) =>
        href.replace(/^(https:\/\/intloom\.ai)?\/zh\//, "$1/"),
      ),
      en.links,
      routePath,
    );
    const code = (file) =>
      readFileSync(file, "utf8").match(/^```[^\n]*\n[\s\S]*?^```/gm) ?? [];
    const translated = sources.get(`/zh${routePath}`);
    assert.deepEqual(code(translated), code(filepath), routePath);
    for (const href of zh.links) {
      if (
        /^(?:https:\/\/intloom\.ai)?\/(docs|packages|apps|examples|skills\/loom-develop)\//.test(
          href,
        ) &&
        !href.endsWith(".json")
      )
        assert.fail(`/zh${routePath} leads to English ${href}`);
    }
  }
  for (const item of entries) {
    if (item.source) {
      assert.equal(
        item.guide,
        `${item.source.repo}/blob/${item.source.commit}/README.md`,
      );
      continue;
    }
    assert.ok(pages.has(item.guide), item.guide);
    assert.ok(pages.has(`/zh${item.guide}`), item.guide);
  }
});

test("the translated glossary keeps the canonical term pairs in order", () => {
  function terms(lang) {
    const { filepath } = documentation(lang).pages.find(({ routePath }) =>
      routePath.endsWith("/docs/maintainers/glossary"),
    );
    const pairs = new Map();
    for (const line of readFileSync(filepath, "utf8").split("\n")) {
      if (!line.startsWith("|") || /^\| (English |--- )\|/.test(line)) continue;
      const cells = line
        .slice(1, -1)
        .split("|")
        .map((cell) => cell.trim());
      assert.equal(cells.length, 3, line);
      assert.ok(cells.every(Boolean), line);
      const [english, chinese] = cells;
      assert.ok(!pairs.has(english), `Duplicate term: ${english}`);
      pairs.set(english, chinese);
    }
    assert.ok(pairs.size > 0);
    return [...pairs];
  }
  assert.deepEqual(terms("zh"), terms("en"));
});

test("documentation figures and both published SVG layouts match their drawings", () => {
  for (const { lang, docs, article, figure, files } of diagrams()) {
    const base = lang === "zh" ? "zh/docs" : "docs";
    const route = `/${base}/${article}`;
    const markdown = readFileSync(new URL(`${article}.md`, docs), "utf8");
    assert.ok(markdown.includes(figure), `Regenerate the figure for ${route}`);
    const references = pages
      .get(route)
      .urls.map((url) => new URL(url, origin + route).href);
    for (const { filename, source } of files) {
      const path = `${base}/diagrams/${filename}`;
      assert.ok(
        references.includes(`${origin}/${path}`),
        `${route} -> ${path}`,
      );
      assert.equal(read(path), source, `Regenerate ${path}`);
    }
  }
});

test("rendered local links, page fragments and asset references resolve", () => {
  for (const [path, page] of pages) {
    for (const reference of page.urls) {
      const url = new URL(reference, origin + path);
      if (url.origin !== origin && url.origin !== "https://intloom.ai")
        continue;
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
