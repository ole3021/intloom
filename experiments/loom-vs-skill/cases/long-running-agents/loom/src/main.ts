import { agent, code, workflow } from "@intloom/loom-sdk";
import * as d from "./domain.js";
const initializer = agent({
  instructions: d.instructions,
  skills: ["./skills/professional-method"],
  resultSchema: d.planSchema,
});
const coder = agent({
  instructions: d.instructions,
  skills: ["./skills/professional-method"],
  resultSchema: d.draftSchema,
});
const checkpoint = code({ fn: d.checkpoint });
const deliver = code({ fn: d.deliver });
export default workflow(d.inputSchema)
  .step("initialize", {
    exec: initializer,
    input: { transform: (_, s) => d.prompt("initializer", s.input) },
  })
  .step("code1", {
    exec: coder,
    input: {
      transform: (_, s) =>
        d.prompt(
          "coding",
          s.input,
          { plan: s.steps.initialize!.data!, draft: null },
          1,
        ),
    },
  })
  .step("save1", {
    exec: checkpoint,
    input: {
      transform: (_, s) => ({
        input: s.input,
        stage: 1,
        plan: s.steps.initialize!.data!,
        draft: s.steps.code1!.data!,
      }),
    },
  })
  .step("code2", {
    exec: coder,
    input: {
      transform: (_, s) =>
        d.prompt(
          "coding",
          s.input,
          { plan: s.steps.initialize!.data!, draft: s.steps.save1!.data! },
          2,
        ),
    },
  })
  .step("save2", {
    exec: checkpoint,
    input: {
      transform: (_, s) => ({
        input: s.input,
        stage: 2,
        plan: s.steps.initialize!.data!,
        draft: s.steps.code2!.data!,
      }),
    },
  })
  .step("code3", {
    exec: coder,
    input: {
      transform: (_, s) =>
        d.prompt(
          "coding",
          s.input,
          { plan: s.steps.initialize!.data!, draft: s.steps.save2!.data! },
          3,
        ),
    },
  })
  .step("save3", {
    exec: checkpoint,
    input: {
      transform: (_, s) => ({
        input: s.input,
        stage: 3,
        plan: s.steps.initialize!.data!,
        draft: s.steps.code3!.data!,
      }),
    },
  })
  .step("deliver", {
    exec: deliver,
    input: {
      transform: (_, s) => ({ input: s.input, draft: s.steps.save3!.data! }),
    },
  })
  .build();
