import * as d from "./domain.mjs";
export async function run({ input, invokeAgent, context, knowledge }) {
  input = await d.inputSchema.parseAsync(input);
  const call = async (role, schema, prior = null) =>
    schema.parseAsync(
      JSON.parse(
        (
          await invokeAgent({
            prompt: d.prompt(role, input, prior),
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
  const plan = await call("planner", d.planSchema);
  let draft = await call("generator", d.draftSchema, { plan });
  let review = await call("evaluator", d.reviewSchema, { plan, draft });
  if (!review.passed) {
    draft = await call("generator", d.draftSchema, { plan, draft, review });
    review = await call("evaluator", d.reviewSchema, {
      plan,
      draft,
      priorReview: review,
    });
  }
  return d.deliver({ input, plan, draft, review }, context);
}
