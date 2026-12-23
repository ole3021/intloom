import { entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";
import { planner } from "./agents/planner.ts";

export const tripInput = z.strictObject({
  prompt: z
    .string()
    .trim()
    .min(1)
    .describe(
      "Your destination, trip length and preferences. Include an existing draft or bookings you want to keep, if any.",
    ),
});

export default entry({
  inputSchema: tripInput,
  component: planner,
});
