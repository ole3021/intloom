import assert from "node:assert/strict";
import { test } from "node:test";
import { captureExecutionResult } from "../dist/executions/result.js";
import { execResultSchema } from "../dist/executions/contracts.js";
import { getRuntimeInfo } from "../dist/executions/runtime-info.js";
import { LoomError } from "../dist/index.js";

const metadata = {
  context: {
    kernel: { version: "0.6.0" },
    loom: { name: "@fixture/result", version: "1.0.0", schemaVersion: "0.6" },
    runtime: getRuntimeInfo(),
  },
  runtime: getRuntimeInfo(),
};

test("one Exec result envelope preserves business values without changing the author's return", async () => {
  for (const value of [undefined, null, false, 0, "", "Hello"]) {
    const result = await captureExecutionResult(
      metadata,
      new AbortController().signal,
      async () => value,
    );
    assert.equal(execResultSchema.safeParse(result).success, true);
    assert.deepEqual(result.result, { status: "succeeded" });
    assert.equal(result.value, value);
    assert.equal(Object.hasOwn(result, "value"), value !== undefined);
    assert.equal(result.metadata, metadata);
  }
});

test("the same envelope carries failure or cancellation, never a partial success value", async () => {
  const failed = await captureExecutionResult(
    metadata,
    new AbortController().signal,
    async () => {
      throw new Error("business failure");
    },
  );
  assert.equal(failed.result.status, "failed");
  assert.equal(failed.result.error.cause.message, "business failure");
  assert.equal(failed.metadata, metadata);
  assert.equal(Object.hasOwn(failed, "value"), false);
  const controller = new AbortController();
  const cancelled = await captureExecutionResult(
    metadata,
    controller.signal,
    async () => {
      controller.abort(new LoomError("cancelled", "user stop"));
      return "late value";
    },
  );
  assert.equal(execResultSchema.safeParse(cancelled).success, true);
  assert.equal(cancelled.result.status, "cancelled");
  assert.equal(cancelled.result.error.message, "user stop");
  assert.equal(cancelled.metadata, metadata);
  assert.equal(Object.hasOwn(cancelled, "value"), false);
});
