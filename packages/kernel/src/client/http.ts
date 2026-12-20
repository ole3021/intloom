import { decodeResult, decodeEvent } from "../protocol/decode.ts";
import { randomUUID } from "node:crypto";
import { snapshotJsonValue } from "../persistence/json.ts";
import { fromErrorData, loomErrorDataSchema, LoomError } from "../errors.ts";
import {
  RunStateGapError,
  type RunStateEvent,
  type SubscribeRunStateOptions,
} from "../protocol/event.ts";
import {
  KernelEndpointUnavailableError,
  kernelProtocolVersion,
  kernelServiceInfoSchema,
  type KernelOperations,
  type KernelServiceInfo,
} from "../protocol/service.ts";

export class SubmissionUnknownError extends TypeError {
  constructor(
    readonly requestId: string,
    cause: unknown,
  ) {
    super(
      `Run acceptance is unknown. Look up request ${requestId} before submitting again.`,
      { cause },
    );
  }
}

export interface KernelClient {
  readonly info: KernelServiceInfo;
  call<K extends keyof KernelOperations>(
    operation: K,
    input: KernelOperations[K]["input"],
    signal?: AbortSignal,
  ): Promise<KernelOperations[K]["result"]>;
  subscribeRunState(
    runId: string,
    options: SubscribeRunStateOptions,
  ): AsyncIterable<RunStateEvent>;
}

function throwRemote(error: unknown, status?: number): never {
  if (
    error &&
    typeof error === "object" &&
    "type" in error &&
    error.type === "state-gap" &&
    "runId" in error &&
    typeof error.runId === "string"
  )
    throw new RunStateGapError(error.runId);
  const failure = fromErrorData(loomErrorDataSchema.parse(error));
  if (status === 412 || status === 503)
    throw new KernelEndpointUnavailableError(
      failure.type,
      failure.message,
      failure,
    );
  throw failure;
}

export async function connectKernel(
  port: number,
  signal?: AbortSignal,
): Promise<KernelClient> {
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid Kernel port");
  const base = `http://127.0.0.1:${port}`;
  const timeout = AbortSignal.timeout(3000);
  const ready = await fetch(`${base}/service`, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    redirect: "error",
  });
  if (ready.status === 503) {
    await ready.body?.cancel();
    throw new KernelEndpointUnavailableError(
      "execution",
      "Kernel service is temporarily unavailable",
    );
  }
  if (!ready.ok)
    throw new Error(`Kernel readiness check returned HTTP ${ready.status}`);
  const info = kernelServiceInfoSchema.parse(await ready.json());
  if (info.accepting === false)
    throw new KernelEndpointUnavailableError("execution", "Kernel is stopping");
  if (info.port !== port) throw new Error("Unexpected Kernel service port");
  if (info.protocolVersion !== kernelProtocolVersion)
    throw new Error(
      `Kernel ${info.kernelVersion} uses protocol ${info.protocolVersion}; this client supports ${kernelProtocolVersion}`,
    );
  const path = `${base}/v${kernelProtocolVersion}`;
  const headers = { "if-match": `"${info.instanceId}"` };
  async function check(response: Response) {
    if (!response.ok) {
      const body = (await response.json()) as { error: unknown };
      throwRemote(body.error, response.status);
    }
    return response;
  }
  return {
    info: { ...info, protocolVersion: kernelProtocolVersion },
    async call<K extends keyof KernelOperations>(
      operation: K,
      input: KernelOperations[K]["input"],
      signal?: AbortSignal,
    ) {
      let requestId: string | undefined;
      let payload: unknown = input;
      if (operation === "startRun" && "input" in input) {
        requestId = input.requestId ?? randomUUID();
        payload = {
          ...input,
          input: snapshotJsonValue(input.input),
          requestId,
        };
      }
      if (operation === "answer" && "answer" in input)
        payload = { ...input, answer: snapshotJsonValue(input.answer) };
      const body = JSON.stringify(payload);
      try {
        const response = await check(
          await fetch(`${path}/${operation}`, {
            method: "POST",
            headers: { ...headers, "content-type": "application/json" },
            redirect: "error",
            body,
            ...(signal && { signal }),
          }),
        );
        return decodeResult(operation, await response.json(), payload);
      } catch (cause) {
        if (requestId && !(cause instanceof LoomError))
          throw new SubmissionUnknownError(requestId, cause);
        throw cause;
      }
    },
    async *subscribeRunState(runId, { cursor, signal, fileDeltas }) {
      const url = new URL(`${path}/events`);
      url.searchParams.set("runId", runId);
      url.searchParams.set("cursor", cursor);
      if (fileDeltas) url.searchParams.set("fileDeltas", "1");
      const response = await check(
        await fetch(url, {
          headers,
          redirect: "error",
          ...(signal && { signal }),
        }),
      );
      const reader = response.body?.getReader();
      if (!reader) throw new Error("Kernel returned no event stream");
      const decoder = new TextDecoder("utf-8", { fatal: true });
      let pending = "";
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          pending += decoder.decode(chunk.value, { stream: true });
          const frames = pending.split("\n\n");
          pending = frames.pop() ?? "";
          for (const frame of frames) {
            const lines = frame.split("\n");
            const data = lines
              .filter((line) => line.startsWith("data:"))
              .map((line) => line.slice(5))
              .join("\n");
            if (!data) continue;
            const value = JSON.parse(data);
            if (lines.includes("event: error")) throwRemote(value);
            yield decodeEvent(value, runId);
          }
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    },
  };
}
