import { z } from "zod";
import { effortSchema } from "../contracts.ts";

const integer = z.int().nonnegative().optional();
const tokenDetails = z
  .object({ reasoning_tokens: integer })
  .optional()
  .catch(undefined);
export const responseMetadata = z
  .object({
    model: z.string().min(1).optional(),
    reasoning: z.object({ effort: effortSchema }).optional().catch(undefined),
    reasoning_effort: effortSchema.optional().catch(undefined),
    usage: z
      .object({
        input_tokens: integer,
        output_tokens: integer,
        output_tokens_details: tokenDetails,
        prompt_tokens: integer,
        completion_tokens: integer,
        completion_tokens_details: tokenDetails,
        total_tokens: integer,
      })
      .nullish(),
  })
  .transform(({ model, usage, reasoning, reasoning_effort }) => ({
    model,
    inputTokens: usage?.input_tokens ?? usage?.prompt_tokens,
    outputTokens: usage?.output_tokens ?? usage?.completion_tokens,
    totalTokens: usage?.total_tokens,
    reportedEffort: reasoning?.effort ?? reasoning_effort,
    reasoningTokens:
      usage?.output_tokens_details?.reasoning_tokens ??
      usage?.completion_tokens_details?.reasoning_tokens,
  }));

type Round = z.infer<typeof responseMetadata>;

// A receipt describes the whole invocation. Preserve zero but never report a partial sum.
export function summarizeReasoning(rounds: readonly (Round | undefined)[]) {
  let reportedEffort = rounds[0]?.reportedEffort;
  let reasoningTokens = rounds[0]?.reasoningTokens;
  for (let i = 1; i < rounds.length; i++) {
    const round = rounds[i];
    if (round?.reportedEffort !== reportedEffort) reportedEffort = undefined;
    if (reasoningTokens === undefined || round?.reasoningTokens === undefined)
      reasoningTokens = undefined;
    else reasoningTokens += round.reasoningTokens;
  }
  return { reportedEffort, reasoningTokens };
}
