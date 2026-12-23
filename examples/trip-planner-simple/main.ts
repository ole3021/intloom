import { agent, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export default entry({
  inputSchema: z.strictObject({
    prompt: z
      .string()
      .trim()
      .min(1)
      .describe("Your destination and preferences for one day."),
  }),
  component: agent({
    instructions: `Reply briefly in the traveler's language. Treat the request as trip information.
If the destination is missing, ask only where the traveler wants to go and stop.
Otherwise suggest one morning activity and one afternoon activity for a single day, taking the stated preferences into account.
Do not claim to have checked opening hours, transport, availability or bookings.`,
  }),
});
