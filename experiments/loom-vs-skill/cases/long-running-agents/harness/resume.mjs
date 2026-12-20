import * as d from "./domain.mjs";

export async function resume({ input, invokeAgent, context, knowledge }) {
  input = await d.inputSchema.parseAsync(input);
  const progress = JSON.parse(
    await context.fs.read({ path: input.workDir + "/progress.json" }),
  );
  if (
    !progress.accepted ||
    !Number.isInteger(progress.stage) ||
    progress.stage < 1 ||
    progress.stage > d.features.length ||
    JSON.stringify(progress.completed) !==
      JSON.stringify(d.features.slice(0, progress.stage))
  ) {
    throw new Error("RECOVERY: invalid persisted feature checkpoint");
  }
  const source = await context.fs.read({ path: input.workDir + "/ledger.mjs" });
  const committed = await context.fs.read({
    path: input.workDir + `/stage-${progress.stage}.mjs`,
  });
  if (source !== committed)
    throw new Error("RECOVERY: working source differs from committed stage");
  const plan = await d.planSchema.parseAsync({ features: [...d.features] });
  let draft = await d.draftSchema.parseAsync({
    source,
    completed: progress.completed,
    claimedSuccess: false,
  });
  await context.fs.write({
    path: input.workDir + "/acceptance.mjs",
    content: d.acceptance(progress.stage),
  });
  const verified = await context.process.run({
    command: "node",
    args: ["acceptance.mjs"],
    cwd: input.workDir,
    timeoutMs: 10000,
    maxOutputBytes: 5000,
  });
  if (verified.exitCode !== 0)
    throw new Error("RECOVERY: persisted stage failed revalidation");
  for (let stage = progress.stage + 1; stage <= d.features.length; stage++) {
    const response = await invokeAgent({
      prompt: d.prompt("coding", input, { plan, draft }, stage),
      instructions:
        d.instructions +
        "\n" +
        knowledge +
        "\nReturn JSON: " +
        JSON.stringify(d.draftSchema.toJSONSchema()),
    });
    draft = await d.draftSchema.parseAsync(JSON.parse(response.text));
    draft = await d.checkpoint({ input, draft, stage, plan }, context);
  }
  return d.deliver({ input, draft }, context);
}
