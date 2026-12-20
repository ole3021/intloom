import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";
import { formatWelcome } from "./src/greeting.ts";
import { localWeather } from "./src/weather.ts";

export const helloInputSchema = z.object({
  nickname: z
    .string({ error: "Enter your nickname as text." })
    .trim()
    .min(1, { error: "Your nickname cannot be blank.", abort: true })
    .max(50, {
      error: "Use at most 50 characters for your nickname.",
      abort: true,
    })
    .regex(
      // biome-ignore lint/suspicious/noControlCharactersInRegex: A nickname must fit on one line.
      /^[^\x00-\x1f\x7f-\x9f\u2028\u2029]+$/,
      { error: "Use one line without control characters for your nickname." },
    )
    .describe("What should I call you? Use a nickname of up to 50 characters."),
});

const welcome = code({
  inputSchema: helloInputSchema,
  outputSchema: z.string(),
  async fn({ nickname }, { signal, runtime, kernel, loom }) {
    const weather = await localWeather(signal);
    return formatWelcome({
      nickname,
      locale: runtime.locale,
      timeZone: runtime.timeZone,
      now: new Date(),
      weather,
      versions: {
        kernel: kernel.version,
        loom: loom.version,
        declaration: loom.schemaVersion,
      },
    });
  },
});

export default entry({
  inputSchema: helloInputSchema,
  inputDescription: { fields: { nickname: { placeholder: "Ada" } } },
  exec: welcome,
});
