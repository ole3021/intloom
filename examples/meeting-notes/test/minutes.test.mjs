import assert from "node:assert/strict";
import { test } from "node:test";
import { inputSchema } from "../schemas/input.ts";
import { analyst, reviewer } from "../agents/minutes.ts";
import { renderMinutes } from "../src/minutes.ts";

test("choose exactly one original transcript or absolute file path", () => {
  assert.deepEqual(inputSchema.parse({ prompt: "  Minutes  " }), {
    prompt: "  Minutes  ",
  });
  for (const invalid of [
    {},
    { prompt: "   " },
    { files: [] },
    { files: ["relative.txt"] },
    { files: ["/a", "/b"] },
    { prompt: "Minutes", files: ["/a"] },
  ]) {
    assert.equal(inputSchema.safeParse(invalid).success, false);
  }
});

test("analyses and reviews reject contradictory model replies", () => {
  const issue = {
    problem: "Missing deadline",
    basis: "Friday",
    revision: "Add Friday",
  };
  for (const [schema, reply] of [
    [analyst.resultSchema, { valid: true, type: null, reason: "Unclear" }],
    [
      analyst.resultSchema,
      { valid: false, type: "sync", reason: "Agenda only" },
    ],
    [reviewer.resultSchema, { passed: true, issues: [issue] }],
    [reviewer.resultSchema, { passed: false, issues: [] }],
  ])
    assert.equal(schema.safeParse(reply).success, false);
});

test("minutes escape Markdown in the file and retain plain text in the summary", () => {
  const reviewed = {
    title: "C# migration #",
    bullets: [
      "1. Confirm the rollout.",
      "# Keep the literal heading marker.",
      "- Keep the existing budget.",
      "Use ~~draft~~ as the literal label.",
    ],
    sections: [
      {
        heading: "Decisions ###",
        points: [
          "2) Maya owns the review.",
          "+ Retain the existing scope.",
          "---",
          "Keep <pending> & [owner] unchanged.",
        ],
      },
    ],
  };
  const { content, summary } = renderMinutes("2026-01-01", reviewed);
  assert.equal(summary, reviewed.bullets.map((text) => `- ${text}`).join("\n"));
  const markdownBullets = [
    "- 1\\. Confirm the rollout.",
    "- \\# Keep the literal heading marker.",
    "- \\- Keep the existing budget.",
    "- Use \\~\\~draft\\~\\~ as the literal label.",
  ].join("\n");
  assert.equal(
    content,
    [
      "# C\\# migration \\#",
      "",
      markdownBullets,
      "",
      "## Decisions \\#\\#\\#",
      "",
      "- 2\\) Maya owns the review.",
      "- \\+ Retain the existing scope.",
      "- \\-\\-\\-",
      "- Keep &lt;pending\\> &amp; \\[owner\\] unchanged.",
      "",
    ].join("\n"),
  );
});

test("file names normalize, replace reserved characters and truncate at 48 code points", () => {
  const title = `Cafe\u0301:/?*${"😀".repeat(52)}`;
  const { base } = renderMinutes("2026-01-01", {
    title,
    bullets: ["item"],
    sections: [{ heading: "Topic", points: ["item"] }],
  });
  assert.equal(base, `2026-01-01-Café-${"😀".repeat(43)}`);
});
