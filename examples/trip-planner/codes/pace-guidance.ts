import { fileURLToPath } from "node:url";
import { code } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export const paceGuidance = code({
  name: "get_pace_guidance",
  description:
    "Read guidance for an explicit pace preference at a known destination. Choose relaxed for less walking or fewer transfers and balanced for a moderate pace.",
  inputSchema: z.strictObject({ pace: z.enum(["relaxed", "balanced"]) }),
  outputSchema: z.strictObject({ guidance: z.string().regex(/\S/u) }),
  async fn({ pace }, context) {
    const reference = new URL(
      `../skills/trip-planning/references/${pace}-pace.md`,
      import.meta.url,
    );
    return {
      guidance: await context.fs.read({ path: fileURLToPath(reference) }),
    };
  },
});
