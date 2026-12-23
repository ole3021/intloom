import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { globSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import cli from "../../cli/package.json" with { type: "json" };

const source = new URL("../../../skills/loom-develop/", import.meta.url);
const dist = new URL("../dist/", import.meta.url);
const archive = fileURLToPath(new URL("skills/loom-develop.tar.gz", dist));
const files = ["SKILL.md", ...globSync("references/*.md", { cwd: source })];
const read = (file) => readFileSync(new URL(file, source), "utf8");

test("the discovery index identifies the exact archive and Skill metadata", () => {
  const index = new URL(".well-known/agent-skills/index.json", dist);
  const { name, description } = parse(
    read("SKILL.md").match(/^---\n([\s\S]*?)\n---\n/)[1],
  );
  const digest = createHash("sha256")
    .update(readFileSync(archive))
    .digest("hex");
  assert.equal(name, "loom-develop");
  assert.deepEqual(JSON.parse(readFileSync(index, "utf8")), {
    $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
    skills: [
      {
        name,
        description,
        type: "archive",
        url: "/skills/loom-develop.tar.gz",
        digest: `sha256:${digest}`,
      },
    ],
  });
});

test("the archive installs the GitHub directory byte for byte with SKILL.md at its root", () => {
  const entries = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" });
  assert.deepEqual(entries.trim().split("\n").sort(), files.toSorted());
  for (const file of files) {
    const body = execFileSync("tar", ["-xOzf", archive, file], {
      encoding: "utf8",
    });
    assert.equal(body, read(file), file);
  }
});

test("online Markdown preserves each document and resolves references from the public entry", () => {
  const base = "https://intloom.ai/skills/loom-develop/";
  const visited = new Set();
  for (const file of files) {
    const path = file === "SKILL.md" ? file : `skills/loom-develop/${file}`;
    const online = readFileSync(new URL(path, dist), "utf8");
    const expected = read(file).replace(/\]\(([^)]+)\)/g, (_, href) => {
      if (href.startsWith("https://")) return `](${href})`;
      const target = new URL(href, base + file);
      assert.ok(target.href.startsWith(base), href);
      const ref = target.pathname.slice(new URL(base).pathname.length);
      assert.ok(files.includes(ref), ref);
      if (file === "SKILL.md") visited.add(ref);
      return `](${target.href})`;
    });
    assert.equal(online, expected, file);
  }
  assert.deepEqual(visited, new Set(files.slice(1)));
  assert.ok(read("references/status.md").includes(`\`${cli.version}\``));
});
