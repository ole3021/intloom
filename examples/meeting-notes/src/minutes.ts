import type { Draft } from "../agents/minutes.ts";

function inline(value: string) {
  return value
    .trim()
    .replace(/\s+/gu, " ")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replace(/[\\`*_[\]|>#~+-]/gu, "\\$&")
    .replace(/^(\d+)([.)])(?=\s)/u, "$1\\$2");
}

export function renderMinutes(date: string, draft: Draft) {
  const title = Array.from(
    draft.title
      .normalize("NFC")
      .replace(/[\\/<>:"|?*\p{Cc}]+/gu, "-")
      .trim(),
  )
    .slice(0, 48)
    .join("");
  const base = `${date}-${title || "meeting-notes"}`;
  const bullets = draft.bullets
    .map((bullet) => `- ${inline(bullet)}`)
    .join("\n");
  const content = [
    `# ${inline(draft.title)}`,
    "",
    bullets,
    "",
    ...draft.sections.flatMap(({ heading, points }) => [
      `## ${inline(heading)}`,
      "",
      ...points.map((point) => `- ${inline(point)}`),
      "",
    ]),
  ].join("\n");
  return {
    base,
    content,
    summary: draft.bullets.map((bullet) => `- ${bullet}`).join("\n"),
  };
}
