import type { AskInput, AskSubmission } from "@intloom/loom-sdk/framework";
import { InputError } from "../input.ts";

export function choiceAnswer(
  question: AskInput,
  choices: readonly string[],
  custom: readonly string[],
): AskSubmission {
  if (!("options" in question)) throw new InputError("choiceOnly");
  if (custom.length && !question.allowCustom)
    throw new InputError("customUnavailable");
  const values = [
    ...choices.map((value) => ({ kind: "option", value })),
    ...custom.map((text) => ({ kind: "custom", text })),
  ];
  if (question.mode === "multiple")
    return { status: "answered", value: values };
  if (values.length !== 1 || !values[0]) throw new InputError("singleOnly");
  return { status: "answered", value: values[0] };
}
