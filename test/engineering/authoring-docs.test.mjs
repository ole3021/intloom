import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";
import { skillMetadataSchema } from "../../packages/loom-sdk/src/loom/skills.ts";

const authoring = new URL("../../skills/loom-develop/", import.meta.url);
const skillFile = new URL("SKILL.md", authoring);
const referenceFiles = readdirSync(new URL("references/", authoring)).filter(
  (file) => file.endsWith(".md"),
);

test("loom-develop follows Agent Skills metadata and links every reference", () => {
  const skill = readFileSync(skillFile, "utf8");
  const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(skill);
  assert.ok(frontmatter);
  const document = parseDocument(frontmatter[1]);
  assert.deepEqual(document.errors, []);
  const metadata = skillMetadataSchema.parse(document.toJS());
  assert.equal(metadata.name, basename(fileURLToPath(authoring)));
  assert.match(metadata.description, /Loom/);
  assert.equal(metadata["allowed-tools"], undefined);
  assert.ok(skill.trim().split("\n").length <= 150);
  assert.deepEqual(referenceFiles.sort(), [
    "agent.md",
    "code.md",
    "package.md",
    "quickstart.md",
    "runtime.md",
    "status.md",
    "verification.md",
    "workflow.md",
  ]);
  for (const file of referenceFiles) {
    assert.ok(skill.includes(`](references/${file})`), file);
  }
});

test("people and coding agents reach the same maintainer glossary", () => {
  const root = new URL("../../", import.meta.url);
  const glossary = new URL("docs/maintainers/glossary.md", root);
  assert.ok(existsSync(glossary));
  for (const file of [
    "README.md",
    "AGENTS.md",
    "docs/maintainers/development.md",
  ]) {
    const page = new URL(file, root);
    const links = readFileSync(page, "utf8").matchAll(/\[[^\]]+\]\(([^)]+)\)/g);
    assert.ok(
      Array.from(links).some(
        ([, href]) => new URL(href, page).href === glossary.href,
      ),
      file,
    );
  }
});

test("authoring references and maintainer guides have resolvable public documentation links", () => {
  const files = [
    skillFile,
    ...referenceFiles.map((file) => new URL(`references/${file}`, authoring)),
    ...[
      "README.md",
      "apps/studio/README.md",
      "docs/README.md",
      "docs/maintainers/development.md",
      "docs/maintainers/glossary.md",
      "examples/README.md",
      "examples/hello-loom/README.md",
      "packages/loom-sdk/README.md",
      "packages/compiler/README.md",
      "packages/kernel/README.md",
      "releases/README.md",
    ].map((file) => new URL(`../../${file}`, import.meta.url)),
  ];
  for (const file of files) {
    const text = readFileSync(file, "utf8").replace(/```[\s\S]*?```/g, "");
    for (const [, href] of text.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
      assert.doesNotMatch(href, /\.design-notes/);
      if (/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(href)) continue;
      const target = new URL(href.split("#")[0], file);
      if (file.href.startsWith(authoring.href))
        assert.ok(target.href.startsWith(authoring.href), `${file}: ${href}`);
      assert.ok(existsSync(target), `${fileURLToPath(file)}: ${href}`);
    }
  }
});

test("Hello metadata and README explain the user capability without authoring contracts", () => {
  const hello = new URL("../../examples/hello-loom/", import.meta.url);
  const metadata = JSON.parse(
    readFileSync(new URL("package.json", hello), "utf8"),
  );
  const declaration = parseDocument(
    readFileSync(new URL("loom.yaml", hello), "utf8"),
  );
  assert.deepEqual(declaration.errors, []);
  const authoringDetails =
    /CodeDefinition|CodeContext|devDependencies|schemaVersion|source-only|@intloom\/|intloom (?:check|build)/;
  for (const description of [
    metadata.description,
    declaration.toJS().description,
  ]) {
    assert.ok(description.trim());
    assert.doesNotMatch(description, authoringDetails);
  }
  const readme = readFileSync(new URL("README.md", hello), "utf8");
  assert.match(readme, /nickname/i);
  assert.match(readme, /greeting/i);
  assert.match(readme, /weather/i);
  assert.doesNotMatch(readme, authoringDetails);
});
