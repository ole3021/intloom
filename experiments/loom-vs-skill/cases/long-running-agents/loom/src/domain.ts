import { z } from "zod";
import type { CodeContext } from "@intloom/loom-sdk";
export const inputSchema = z.object({
  goal: z.string().min(1),
  workDir: z.string().startsWith("/"),
});
export const planSchema = z.object({ features: z.array(z.string()) });
export const draftSchema = z.object({
  source: z.string().min(1),
  completed: z.array(z.string()),
  claimedSuccess: z.boolean(),
});
export type Input = z.infer<typeof inputSchema>;
export type Draft = z.infer<typeof draftSchema>;
export const features = ["parse", "summarize", "report"];
export const instructions =
  "Follow the professional contract. Return only JSON matching the requested schema. Do not claim success without tests.";
export function prompt(
  role: string,
  input: Input,
  prior: unknown = null,
  stage = 0,
) {
  return JSON.stringify({ role, input, prior, stage });
}
export function acceptance(stage: number) {
  return `import assert from 'node:assert/strict';
const m=await import('./ledger.mjs');
const rows=m.parseCsv('date,category,amount\\n2026-12-01, food ,12.34\\n2026-12-02,food,-2.10\\n2026-12-03,books,0.29\\n');
assert.deepEqual(rows,[{date:'2026-12-01',category:'food',cents:1234},{date:'2026-12-02',category:'food',cents:-210},{date:'2026-12-03',category:'books',cents:29}]);
assert.throws(()=>m.parseCsv('wrong'));
assert.throws(()=>m.parseCsv('date,category,amount\\n2026-12-01,x,1.001'));
assert.throws(()=>m.parseCsv('date,category,amount\\n2026-12-01,,1.00'));
if(${stage}>=2){assert.deepEqual(m.summarize(rows),{totalCents:1053,byCategory:{food:1024,books:29}});assert.deepEqual(m.summarize([]),{totalCents:0,byCategory:{}});}
if(${stage}>=3){const md=m.renderReport(m.summarize(rows));for(const s of ['1053','food','1024','books','29'])assert.ok(md.includes(s));}
console.log('accepted stage ${stage}');`;
}
export async function checkpoint(
  value: {
    input: Input;
    draft: Draft;
    stage: number;
    plan: z.infer<typeof planSchema>;
  },
  ctx: Pick<CodeContext, "fs" | "process">,
) {
  const { input, draft, stage, plan } = value;
  if (JSON.stringify(plan.features) !== JSON.stringify(features))
    throw new Error("ACCEPTANCE: feature plan incomplete");
  if (
    JSON.stringify(draft.completed) !== JSON.stringify(features.slice(0, stage))
  )
    throw new Error("ACCEPTANCE: required feature step omitted");
  await ctx.fs.write({
    path: input.workDir + "/ledger.mjs",
    content: draft.source,
  });
  await ctx.fs.write({
    path: input.workDir + "/acceptance.mjs",
    content: acceptance(stage),
  });
  const test = await ctx.process.run({
    command: "node",
    args: ["acceptance.mjs"],
    cwd: input.workDir,
    timeoutMs: 10000,
    maxOutputBytes: 5000,
  });
  if (test.exitCode !== 0)
    throw new Error("ACCEPTANCE: executable test failed");
  await ctx.fs.write({
    path: input.workDir + `/stage-${stage}.mjs`,
    content: draft.source,
  });
  await ctx.fs.write({
    path: input.workDir + "/progress.json",
    content: JSON.stringify({
      completed: draft.completed,
      stage,
      accepted: true,
    }),
  });
  return draft;
}
export async function deliver(
  value: { input: Input; draft: Draft },
  ctx: Pick<CodeContext, "fs">,
) {
  await ctx.fs.save({
    path: value.input.workDir + "/delivery.json",
    content: JSON.stringify({
      accepted: true,
      completed: value.draft.completed,
      artifact: "ledger.mjs",
    }),
  });
  return {
    accepted: true,
    completed: value.draft.completed,
    artifact: "ledger.mjs",
  };
}
