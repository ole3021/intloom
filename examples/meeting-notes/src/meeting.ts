import { code, agent, workflow, outcome } from "@intloom/loom-sdk";
import { z } from "zod";

const absolutePathSchema = z
  .string()
  .refine(
    (path) =>
      !path.includes("\0") &&
      (path.startsWith("/") ||
        /^[A-Za-z]:[\\/]/.test(path) ||
        /^\\\\[^\\]+\\[^\\]+/.test(path)),
    "Expected an absolute path",
  );
const text = z.string().trim().min(1);
export const inputSchema = z.union([
  z.strictObject({ prompt: text.describe("Original meeting text") }),
  z.strictObject({
    files: z
      .tuple([absolutePathSchema])
      .describe("One UTF-8 meeting source file"),
  }),
]);

const skill = ["./skills/meeting-minutes"];
const analysisSchema = z
  .strictObject({
    valid: z.boolean(),
    type: z.enum(["action", "review", "sync", "exploration"]).nullable(),
    reason: text,
  })
  .refine(
    ({ valid, type }) => valid === (type !== null),
    "Only a valid source has a meeting type",
  );
const draftSchema = z.strictObject({
  title: text,
  bullets: z.array(text).min(1),
  sections: z
    .array(z.strictObject({ heading: text, points: z.array(text).min(1) }))
    .min(1),
});
const reviewSchema = z
  .strictObject({
    passed: z.boolean(),
    issues: z.array(
      z.strictObject({ problem: text, basis: text, revision: text }),
    ),
  })
  .refine(
    ({ passed, issues }) => passed === (issues.length === 0),
    "A failed review must include its issues",
  );

const analyst = agent({
  instructions:
    "Decide whether the supplied original contains a real meeting and select the best minutes type. Give a brief reason; use null for the type of an invalid source.",
  skills: skill,
  resultSchema: analysisSchema,
});
const writer = agent({
  instructions:
    "Draft minutes from the full original in the selected type. Include a title, detailed sections and a short set of bullets from the same draft. If a prior draft and review issues are supplied, revise it against the original.",
  skills: skill,
  resultSchema: draftSchema,
});
const reviewer = agent({
  instructions:
    "Independently compare the supplied draft, including every highlight, against the entire original. Return a passing review only if it is faithful and complete enough to deliver; otherwise describe the changes needed.",
  skills: skill,
  resultSchema: reviewSchema,
});

type Draft = z.output<typeof draftSchema>;
const prepare = code({
  inputSchema,
  async fn(input, context) {
    if (context.mode !== "run") throw new Error("Meeting notes require a Run");
    const source =
      "prompt" in input
        ? input.prompt
        : await context.fs.read({ path: input.files[0] });
    if (!source.trim()) return null;
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: context.runtime.timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(context.startedAt));
    const date = ["year", "month", "day"]
      .map((part) => parts.find(({ type }) => type === part)?.value)
      .join("-");
    return { source, date };
  },
});

function inline(value: string) {
  return value
    .trim()
    .replace(/\s+/gu, " ")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replace(/[\\`*_[\]|>#~+-]/gu, "\\$&")
    .replace(/^(\d+)([.)])(?=\s)/u, "$1\\$2");
}

const save = code({
  async fn({ date, draft }: { date: string; draft: Draft }, context) {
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
    for (let index = 1; ; index++) {
      const filename = `${base}${index === 1 ? "" : `-${index}`}.md`;
      try {
        await context.fs.save({
          path: filename,
          content,
          description: "Complete meeting minutes",
        });
        return outcome({
          summary: draft.bullets.map((bullet) => `- ${bullet}`).join("\n"),
          items: [{ label: "Minutes", text: draft.title, path: filename }],
        });
      } catch (error) {
        if (
          !(
            error instanceof Error &&
            error.name === "LoomError" &&
            "details" in error &&
            error.details &&
            typeof error.details === "object" &&
            "code" in error.details &&
            error.details.code === "EEXIST"
          )
        )
          throw error;
      }
    }
  },
});

function data<T>(result: { readonly data?: T } | undefined): T {
  if (result?.data === undefined)
    throw new Error("Required meeting material is missing");
  return result.data;
}

export default workflow(inputSchema)
  .step("prepare", {
    exec: prepare,
    output: {
      transform: (material) =>
        material
          ? { data: material }
          : {
              error: outcome({
                summary: "The selected file contains no meeting text.",
              }),
              next: "_completed_",
            },
    },
  })
  .step("analyze", {
    exec: analyst,
    input: {
      transform: (_, step) =>
        JSON.stringify({ source: data(step.steps.prepare).source }),
    },
    output: {
      transform: (result) =>
        result.valid
          ? { data: result }
          : { error: outcome({ summary: result.reason }), next: "_completed_" },
    },
  })
  .step("draft", {
    exec: writer,
    input: {
      transform: (_, step) =>
        JSON.stringify({
          source: data(step.steps.prepare).source,
          type: data(step.steps.analyze).type,
        }),
    },
  })
  .step("review", {
    exec: reviewer,
    input: {
      transform: (_, step) =>
        JSON.stringify({
          source: data(step.steps.prepare).source,
          draft: data(step.steps.draft),
        }),
    },
    output: {
      transform: (verdict) =>
        verdict.passed ? { data: verdict, next: "deliver" } : { data: verdict },
    },
    next: { deliver: "save" },
  })
  .step("revise", {
    exec: writer,
    input: {
      transform: (_, step) =>
        JSON.stringify({
          source: data(step.steps.prepare).source,
          type: data(step.steps.analyze).type,
          priorDraft: data(step.steps.draft),
          issues: data(step.steps.review).issues,
        }),
    },
  })
  .step("recheck", {
    exec: reviewer,
    input: {
      transform: (_, step) =>
        JSON.stringify({
          source: data(step.steps.prepare).source,
          draft: data(step.steps.revise),
        }),
    },
    output: {
      transform: (verdict) =>
        verdict.passed
          ? { data: verdict }
          : {
              error: outcome({
                summary: "The revised minutes did not pass review.",
                items: verdict.issues.map(({ problem, revision }) => ({
                  label: problem,
                  text: revision,
                })),
              }),
              next: "_completed_",
            },
    },
  })
  .step("save", {
    exec: save,
    input: {
      transform: (_, step) => ({
        date: data(step.steps.prepare).date,
        draft: step.steps.recheck
          ? data(step.steps.revise)
          : data(step.steps.draft),
      }),
    },
  })
  .build();
