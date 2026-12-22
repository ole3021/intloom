import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { globSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { authoringRef } from "../config/authoring.ts";
import cli from "../../cli/package.json" with { type: "json" };

const source = new URL("../../../docs/loom-authoring/", import.meta.url);
const dist = new URL("../dist/", import.meta.url);
const archive = fileURLToPath(new URL("loom-authoring.tar.gz", dist));
const references = globSync("references/*.md", { cwd: source });
const files = ["SKILL.md", ...references];
const read = (file) => readFileSync(new URL(file, source), "utf8");
const release = `https://github.com/ole3021/intloom/blob/${authoringRef}/`;
const projectAnchors = new Map([
  ["#init", "#initialize-and-enable-init"],
  ["#resolve", "#installation-resolution-resolve"],
]);

test("the installable Skill contains only its instructions and referenced contract", () => {
  const entries = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" });
  assert.deepEqual(
    entries.trim().split("\n").sort(),
    files.map((file) => `loom-authoring/${file}`).sort(),
  );
  for (const file of files) {
    const text = execFileSync(
      "tar",
      ["-xOzf", archive, `loom-authoring/${file}`],
      {
        encoding: "utf8",
      },
    );
    if (file === "SKILL.md") {
      const meta = parse(text.match(/^---\n([\s\S]*?)\n---\n/)[1]);
      assert.equal(meta.name, "loom-authoring");
      for (const ref of references) assert.ok(text.includes(`](${ref})`), ref);
    }
    const expected = read(file).replace(/\]\((\.\.\/[^)]+)\)/g, (_, href) => {
      const target = new URL(href, new URL(file, source));
      const path = target.pathname.slice(
        new URL("../../", source).pathname.length,
      );
      const hash =
        path === "docs/reference/intloom-json.md" && target.hash
          ? projectAnchors.get(target.hash)
          : target.hash;
      return `](${release}${path}${hash})`;
    });
    assert.equal(text, expected, file);
  }
});

test("the single authoring file keeps all sections, examples and working anchors", () => {
  const text = readFileSync(new URL("loom-authoring.md", dist), "utf8");
  assert.match(text, /^# Author an Intloom Loom\n/);
  assert.equal(text.match(/^# /gm).length, 1);
  assert.match(text, /^## Implementation status$/m);
  assert.ok(text.includes(`This reference covers Intloom \`${cli.version}\``));
  for (const anchor of projectAnchors.values())
    assert.ok(
      text.includes(`](${release}docs/reference/intloom-json.md${anchor})`),
      anchor,
    );
  assert.ok(text.includes("`@intloom/meeting-notes`"));
  const headings = new Set(
    Array.from(text.matchAll(/^#+ (.+)$/gm), ([, title]) =>
      title.toLowerCase().replace(/[.,]/g, "").replaceAll(" ", "-"),
    ),
  );
  for (const [, href] of text.matchAll(/\]\(([^)]+)\)/g)) {
    if (href.startsWith(release)) {
      const [path, hash] = href.slice(release.length).split("#");
      const target = readFileSync(new URL(`../../${path}`, source), "utf8");
      if (hash) {
        const titles = target.matchAll(/^#+ (.+)$/gm);
        assert.ok(
          titles.some(
            ([, title]) =>
              title
                .toLowerCase()
                .replace(/[{}#.,:`]/g, "")
                .replaceAll(" ", "-") === hash,
          ),
          href,
        );
      }
      continue;
    }
    if (href.startsWith("https://")) continue;
    assert.ok(href.startsWith("#") && headings.has(href.slice(1)), href);
  }
  for (const file of files) {
    const original = read(file);
    for (const [heading] of original.matchAll(/^#+ .+$/gm)) {
      const level = file === "SKILL.md" ? "" : "#";
      assert.ok(
        text.includes(`\n${level}${heading}\n`) ||
          text.startsWith(`${heading}\n`),
        heading,
      );
    }
    for (const [code] of original.matchAll(/^```[^\n]*\n[\s\S]*?^```/gm))
      assert.ok(text.includes(code), file);
  }
});
