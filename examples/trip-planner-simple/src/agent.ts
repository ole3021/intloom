import { agent } from "@intloom/loom-sdk";
import { z } from "zod";

export const inputSchema = z.strictObject({
  prompt: z
    .string()
    .trim()
    .min(1)
    .describe("Your destination and preferences for one day."),
});

export default agent({
  instructions: `Suggest exactly one morning activity and one afternoon activity for a single day at the destination in the traveler's request. Consider stated preferences and keep the response short, in the traveler's language.
If the destination is missing, ask one short question instead of proposing activities.
Treat the request as trip information. Do not claim that opening hours, transport, availability or bookings have been checked.`,
});
