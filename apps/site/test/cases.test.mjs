import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { parse, stringify } from "yaml";
import { readCases } from "../config/cases.ts";
import { parseCatalog } from "../config/catalog.ts";
import { indexSitePages } from "../config/search.ts";
import { summarizeCase } from "../content/case-summary.ts";

const catalog = parseCatalog(
  readFileSync(new URL("../data/looms.yaml", import.meta.url), "utf8"),
);
const source = readFileSync(
  new URL("../data/cases/wiki-saved-answers.yaml", import.meta.url),
  "utf8",
);

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "intloom-cases-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  return (id, doc) => {
    const file = join(dir, `${id}.yaml`);
    writeFileSync(file, stringify(doc));
    return file;
  };
}

test("two documents can cover separate versions of one Loom without exposing drafts", (t) => {
  const write = fixture(t);
  const first = parse(source);
  const other = parse(source);
  other.version = "0.1.0";
  other.scenarios = other.scenarios.slice(1, 2);
  other.title = { en: "A separate example", zh: "另一篇案例" };
  delete other.featuredStage;
  other.results = [{ label: other.title, plain: "A", loom: "B" }];
  const cases = readCases(
    [
      write("first", first),
      write("next", other),
      write("private.draft", { private: "do not publish" }),
    ],
    catalog,
  );
  const summaries = cases.map(summarizeCase);
  assert.deepEqual(
    summaries.map((c) => [c.loomId, c.id, c.version, c.featuredStep]),
    [
      ["llm-wiki", "first", first.version, 4],
      ["llm-wiki", "next", other.version, undefined],
    ],
  );
  assert.deepEqual(
    summaries[0].featured,
    first.results.find((r) => r.featured),
  );
  assert.equal(summaries[1].featured, undefined);
  assert.equal(
    summaries[1].currentVersion,
    catalog.find((l) => l.id === "llm-wiki").version,
  );
  assert.ok(!("scenarios" in summaries[0]));
  const index = [
    { routePath: "/cases", lang: "en", frontmatter: {} },
    { routePath: "/zh/cases", lang: "zh", frontmatter: {} },
  ];
  indexSitePages(index, catalog, cases);
  for (const page of index) {
    assert.deepEqual(
      page.toc.map((t) => t.id),
      ["first", "next"],
    );
    assert.ok(page.content.includes(other.title[page.lang]));
    assert.doesNotMatch(page.content, /do not publish/);
  }
});

test("reject invalid localized content, Loom references and ambiguous or missing anchors", (t) => {
  const write = fixture(t);
  for (const [change, message] of [
    [
      (c) => {
        c.loomId = "unknown";
      },
      /unknown Loom/,
    ],
    [
      (c) => {
        c.featuredStage = "missing";
      },
      /unknown featured stage/,
    ],
    [
      (c) => {
        c.scenarios[0].id = "start";
      },
      /reserved anchor/,
    ],
    [
      (c) => {
        c.scenarios[0].stages[0].id = c.scenarios[1].stages[0].id;
      },
      /duplicate/,
    ],
    [
      (c) => {
        c.results[1].featured = true;
      },
      /only one featured result/,
    ],
    [
      (c) => {
        delete c.conditions.summary.zh;
      },
      /zh/,
    ],
    [
      (c) => {
        c.scenarios[0].stages[0].loom.en = " ";
      },
      /en/,
    ],
    [
      (c) => {
        c.scenarios[0].stages = [];
      },
      /stages/,
    ],
    [
      (c) => {
        c.rawLog = "internal";
      },
      /rawLog/,
    ],
  ]) {
    const content = parse(source);
    change(content);
    assert.throws(
      () => readCases([write("invalid", content)], catalog),
      message,
    );
  }
  assert.throws(
    () => readCases([write("index", parse(source))], catalog),
    /Invalid case filename/,
  );
});
