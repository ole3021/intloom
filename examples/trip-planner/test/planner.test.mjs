import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import trip from "../main.ts";

const {
  resultSchema,
  tools: [paceTool],
} = trip.component;
const day = {
  title: "Day 1",
  date: "2028-02-29",
  activities: [
    {
      kind: "place",
      title: "Garden",
      description: "Explore the paths.",
      location: { name: "Suzhou" },
    },
    { kind: "meal", title: "Lunch", description: "Stop nearby." },
  ],
};
const plan = {
  title: "Garden weekend",
  destination: "Suzhou",
  days: [day],
  preparation: ["Pack water."],
  verifyBeforeTrip: ["Opening times"],
  assumptions: ["One day"],
};

test("a planned trip keeps structured details and displays activities in order", () => {
  const data = { status: "planned", summary: "A quiet day", plan };
  const display = resultSchema.parse(data);
  assert.deepEqual(display.data, data);
  assert.equal(display.summary, data.summary);
  assert.deepEqual(display.items, [
    {
      label: "Day 1 · 2028-02-29",
      text: "Garden (Suzhou): Explore the paths.\nLunch: Stop nearby.",
    },
    { label: "Preparation", text: "Pack water." },
    { label: "Check before leaving", text: "Opening times" },
    { label: "Assumption", text: "One day" },
  ]);
});

test("a destination question is a complete result and cannot include a plan", () => {
  const data = { status: "needs_info", question: "Where to?" };
  const display = resultSchema.parse(data);
  assert.equal(display.summary, data.question);
  assert.deepEqual(display.data, data);
  assert.equal(display.items, undefined);
  assert.equal(resultSchema.safeParse({ ...data, plan }).success, false);
});

test("optional dates must be real calendar dates when supplied", () => {
  for (const date of [null, "2027-02-29"]) {
    const result = resultSchema.safeParse({
      status: "planned",
      summary: "A quiet day",
      plan: { ...plan, days: [{ ...day, date }] },
    });
    assert.equal(result.success, false);
    assert.deepEqual(result.error.issues[0].path, ["plan", "days", 0, "date"]);
  }
});

test("each supported pace reads its own packaged guidance", async () => {
  const context = { fs: { read: ({ path }) => readFile(path, "utf8") } };
  for (const pace of ["relaxed", "balanced"]) {
    const input = paceTool.inputSchema.parse({ pace });
    const { guidance } = await paceTool.fn(input, context);
    assert.ok(guidance.toLowerCase().startsWith(`# ${pace} pace`));
  }
  assert.equal(
    paceTool.inputSchema.safeParse({ pace: "../other" }).success,
    false,
  );
});
