import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";
import { parseCatalog } from "../config/catalog.ts";
import { catalogText, modelLabel } from "../content/catalog.ts";

const source = readFileSync(
  new URL("../data/looms.yaml", import.meta.url),
  "utf8",
);
const items = parseCatalog(source);
const [hello, , wiki, trip] = parse(source);

test("examples use local manifests and external guides use the listed source revision", () => {
  for (const item of items) {
    if (item.source) {
      const { repo, commit, packageName, version } = item.source;
      assert.equal(item.packageName, packageName);
      assert.equal(item.version, version);
      assert.equal(item.guide, `${repo}/blob/${commit}/README.md`);
      continue;
    }
    const manifest = JSON.parse(
      readFileSync(
        new URL(`../../../examples/${item.id}/package.json`, import.meta.url),
        "utf8",
      ),
    );
    assert.equal(item.packageName, manifest.name);
    assert.equal(item.version, manifest.version);
    assert.match(item.guide, /^\/examples\//);
  }
});

test("catalog search covers the task, operation name and deliverable in each language", () => {
  const find = (term, lang) =>
    items
      .filter((item) => catalogText(item, lang).includes(term))
      .map((item) => item.id);
  for (const term of ["更正", "问答", "检查 Wiki"])
    assert.deepEqual(find(term, "zh"), ["llm-wiki"]);
  assert.deepEqual(find("旅行指南", "zh"), ["trip-guide"]);
  assert.deepEqual(find("Ask the wiki", "en"), ["llm-wiki"]);
  assert.deepEqual(find("guide.json", "en"), ["trip-guide"]);
});

test("planning, offline examples and online publishing have distinct requirements", () => {
  const item = items.find((row) => row.id === "trip-guide");
  assert.equal(modelLabel(item, "zh"), "按操作而定");
  const [plan, sample, preferences, online] = item.operations;
  assert.deepEqual(
    item.operations.map((op) => op.entryId),
    ["main", "sample", "preferences", "online"],
  );
  assert.equal(plan.requiresModel, true);
  assert.equal(plan.network.zh, "公开检索可选");
  assert.equal(sample.requiresModel, false);
  assert.equal(sample.network.zh, "无需联网");
  assert.equal(preferences.requiresModel, false);
  assert.equal(online.requiresModel, false);
  assert.match(online.network.zh, /需联网/);
});

test("catalog rejects ambiguous sources, operation IDs and requirements", () => {
  const check = (...rows) => parseCatalog(JSON.stringify(rows));
  assert.throws(() => check(wiki, wiki), /Duplicate Loom id/);
  assert.throws(() => check({ ...hello, guide: "//example.org" }));
  assert.throws(() => check({ ...wiki, guide: hello.guide }), /pinned README/);
  assert.throws(() =>
    check({
      ...wiki,
      source: { ...wiki.source, repo: "http://example.org/wiki" },
    }),
  );
  assert.throws(() =>
    check({ ...wiki, source: { ...wiki.source, commit: "main" } }),
  );
  assert.throws(
    () =>
      check({ ...trip, operations: [...trip.operations, trip.operations[0]] }),
    /Duplicate operation/,
  );
  assert.throws(
    () => check({ ...trip, requiresModel: false, network: hello.network }),
    /requirements/,
  );
  assert.throws(
    () =>
      check({
        ...trip,
        operations: [{ ...trip.operations[0], network: undefined }],
      }),
    /requirements/,
  );
  assert.throws(
    () => check({ ...hello, requiresModel: undefined, network: undefined }),
    /requirements/,
  );
});
