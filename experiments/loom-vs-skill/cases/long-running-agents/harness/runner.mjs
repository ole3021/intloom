import * as d from "./domain.mjs";
export async function run({ input, invokeAgent, context, knowledge }) {
  input = await d.inputSchema.parseAsync(input);
  const call = async (role, schema, prior = null, stage = 0) =>
    schema.parseAsync(
      JSON.parse(
        (
          await invokeAgent({
            prompt: d.prompt(role, input, prior, stage),
            instructions:
              d.instructions +
              "\n" +
              knowledge +
              "\nReturn JSON: " +
              JSON.stringify(schema.toJSONSchema()),
          })
        ).text,
      ),
    );
  const plan = await call("initializer", d.planSchema);
  let draft = null;
  for (let stage = 1; stage <= 3; stage++) {
    draft = await call("coding", d.draftSchema, { plan, draft }, stage);
    draft = await d.checkpoint({ input, draft, stage, plan }, context);
  }
  return d.deliver({ input, draft }, context);
}
