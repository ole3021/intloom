import type { CodeContext, CodeFn } from "@intloom/loom-sdk/framework";

export async function executeCode<Input, Output>(
  fn: CodeFn<Input, Output>,
  input: Input,
  context: CodeContext,
): Promise<Output> {
  return fn(input, context);
}
