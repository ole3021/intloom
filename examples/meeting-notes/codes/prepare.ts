import { code } from "@intloom/loom-sdk";
import type { z } from "@intloom/loom-sdk/zod";
import type { inputSchema } from "../schemas/input.ts";

export const prepare = code({
  async fn(input: z.output<typeof inputSchema>, context) {
    const source =
      "prompt" in input
        ? input.prompt.trim()
        : await context.fs.read({ path: input.files[0] });
    if (!source.trim()) return { kind: "empty" as const };
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: context.runtime.timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(context.startedAt));
    const date = ["year", "month", "day"]
      .map((part) => parts.find(({ type }) => type === part)?.value)
      .join("-");
    return { kind: "ready" as const, source, date };
  },
});
