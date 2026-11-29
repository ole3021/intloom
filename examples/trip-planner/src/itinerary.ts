import { z } from "zod";

const text = z.string().trim().min(1);
const activity = z.strictObject({
  kind: z.enum(["place", "meal", "experience", "transport", "lodging", "note"]),
  title: text,
  description: text,
  location: z
    .strictObject({ name: text })
    .optional()
    .describe(
      "A named location for this activity, when relevant. Otherwise omit this field.",
    ),
});
const day = z.strictObject({
  title: text,
  date: z.iso
    .date()
    .optional()
    .describe(
      "The explicitly supplied calendar date for this day. Omit when no date was supplied.",
    ),
  activities: z.array(activity).min(1),
});
const plan = z.strictObject({
  title: text,
  destination: text,
  days: z.array(day).min(1),
  preparation: z.array(text),
  verifyBeforeTrip: z.array(text),
  assumptions: z.array(text),
});

export const itinerarySchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("planned"), plan, summary: text }),
  z.strictObject({
    status: z.literal("needs_info"),
    question: text.describe("One short question asking for the destination."),
  }),
]);
