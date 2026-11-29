import type { CodeContext, CodeDefinition } from "@intloom/loom-sdk";
import { z } from "zod";
import { formatGreeting, formatUsage, selectLanguage } from "./messages.ts";
import { localWeather } from "./weather.ts";

export const helloInputSchema = z.object({
  nickname: z
    .string()
    .trim()
    .min(1)
    .max(50)
    // biome-ignore lint/suspicious/noControlCharactersInRegex: A nickname must fit on one line.
    .regex(/^[^\x00-\x1f\x7f-\x9f\u2028\u2029]+$/)
    .describe("What should I call you? Use a nickname of up to 50 characters."),
});

type HelloInput = z.output<typeof helloInputSchema>;

async function helloFn(
  input: HelloInput,
  context: CodeContext,
): Promise<string> {
  context.signal.throwIfAborted();
  const versions = {
    kernel: context.kernel.version,
    loom: context.loom.version,
    declaration: context.loom.schemaVersion,
  };
  const { locale, timeZone } = context.runtime;
  const language = selectLanguage(locale);
  const weather = await localWeather(context.signal);
  context.signal.throwIfAborted();
  const now = new Date();
  const time = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(now);
  const hour = Number(
    new Intl.DateTimeFormat("en", {
      timeZone,
      hour: "numeric",
      hourCycle: "h23",
    }).format(now),
  );

  return `${formatGreeting({
    nickname: input.nickname,
    language,
    hour,
    weather,
    time,
    timeZone,
  })}\n\n${formatUsage(language, versions)}\n`;
}

export default {
  fn: helloFn,
  outputSchema: z.string(),
} satisfies CodeDefinition<HelloInput, string>;
