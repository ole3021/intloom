import { code, outcome } from "@intloom/loom-sdk";
import type { Draft } from "../agents/minutes.ts";
import { renderMinutes } from "../src/minutes.ts";

export const save = code({
  async fn({ date, draft }: { date: string; draft: Draft }, context) {
    const { base, content, summary } = renderMinutes(date, draft);
    for (let index = 1; ; index++) {
      const filename = `${base}${index === 1 ? "" : `-${index}`}.md`;
      try {
        await context.fs.save({
          path: filename,
          content,
          description: "Complete meeting minutes",
        });
        return outcome({
          summary,
          data: { delivered: true, reason: "delivered" },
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
