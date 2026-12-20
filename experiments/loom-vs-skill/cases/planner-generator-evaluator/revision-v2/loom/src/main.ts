import { agent, code, workflow } from "@intloom/loom-sdk";
import * as d from "./domain.js";
const planner = agent({
  instructions: d.instructions,
  skills: ["./skills/professional-method"],
  resultSchema: d.planSchema,
});
const generator = agent({
  instructions: d.instructions,
  skills: ["./skills/professional-method"],
  resultSchema: d.draftSchema,
});
const evaluator = agent({
  instructions: d.instructions,
  skills: ["./skills/professional-method"],
  resultSchema: d.reviewSchema,
});
const deliver = code({ fn: d.deliver });
export default workflow(d.inputSchema)
  .step("plan", {
    exec: planner,
    input: { transform: (_, s) => d.prompt("planner", s.input) },
  })
  .step("draft", {
    exec: generator,
    input: {
      transform: (_, s) =>
        d.prompt("generator", s.input, { plan: s.steps.plan!.data! }),
    },
  })
  .step("review", {
    exec: evaluator,
    input: {
      transform: (_, s) =>
        d.prompt("evaluator", s.input, {
          plan: s.steps.plan!.data!,
          draft: s.steps.draft!.data!,
        }),
    },
    output: {
      transform: (r) => (r.passed ? { data: r, next: "deliver" } : { data: r }),
    },
    next: { deliver: "deliver" },
  })
  .step("revise", {
    exec: generator,
    input: {
      transform: (_, s) =>
        d.prompt("generator", s.input, {
          plan: s.steps.plan!.data!,
          draft: s.steps.draft!.data!,
          review: s.steps.review!.data!,
        }),
    },
  })
  .step("recheck", {
    exec: evaluator,
    input: {
      transform: (_, s) =>
        d.prompt("evaluator", s.input, {
          plan: s.steps.plan!.data!,
          draft: s.steps.revise!.data!,
          priorReview: s.steps.review!.data!,
        }),
    },
  })
  .step("deliver", {
    exec: deliver,
    input: {
      transform: (_, s) => ({
        input: s.input,
        plan: s.steps.plan!.data!,
        draft: s.steps.revise?.data ?? s.steps.draft!.data!,
        review: s.steps.recheck?.data ?? s.steps.review!.data!,
      }),
    },
  })
  .build();
