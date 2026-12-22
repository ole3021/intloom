import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { z } from "zod";
import {
  decodeUtf8,
  supportedLoomProtocols,
} from "@intloom/loom-sdk/framework";
import { LoomError, toErrorData } from "../errors.ts";
import { busyError, isSqliteBusy } from "../persistence/busy.ts";
import { RunStateGapError } from "../protocol/event.ts";
import { RunInterruptedError } from "../runs/contracts.ts";
import {
  KernelEndpointUnavailableError,
  kernelProtocolVersion,
  type KernelServiceInfo,
} from "../protocol/service.ts";
import { openRuntime, type ServerOptions } from "../runtime.ts";
import { applicationOperations } from "../operations.ts";
import { kernelBuild } from "./release.ts";
import {
  controlPrefix,
  kernelControlVersion,
  type KernelRelease,
} from "../protocol/control.ts";

function json(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(value));
}

function failure(error: unknown) {
  if (error instanceof RunInterruptedError)
    return {
      type: "execution" as const,
      message: error.message,
      details: { runId: error.run.runId },
    };
  if (error instanceof RunStateGapError)
    return {
      type: "state-gap" as const,
      runId: error.runId,
      message: error.message,
    };
  if (error instanceof LoomError) return toErrorData(error);
  if (error instanceof z.ZodError)
    return {
      type: "validation" as const,
      message: "Invalid Kernel request",
      details: {
        issues: error.issues.map(({ path, message }) => ({ path, message })),
      },
    };
  return {
    type: "internal" as const,
    message: error instanceof Error ? error.message : "Kernel operation failed",
  };
}

export async function listenKernel(
  options: ServerOptions,
  release?: KernelRelease,
) {
  const http = createServer((request, response) => {
    const started = performance.now();
    void serve(request, response).catch((error: unknown) => {
      if (response.destroyed) return;
      const info = failure(
        isSqliteBusy(error) ? busyError("operation", started) : error,
      );
      if (response.headersSent)
        response.end(`event: error\ndata: ${JSON.stringify(info)}\n\n`);
      else {
        const status =
          error instanceof KernelEndpointUnavailableError
            ? 503
            : info.type === "internal"
              ? 500
              : 400;
        json(response, status, { error: info });
      }
    });
  });
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  const address = http.address();
  if (!address || typeof address === "string")
    throw new Error("No loopback port");
  const opening = openRuntime(options, undefined, address.port, release).catch(
    (error: unknown) => {
      http.close();
      throw error;
    },
  );
  const kernel = await opening;
  const info: KernelServiceInfo = {
    dataDir: kernel.dataDir,
    instanceId: kernel.instanceId,
    port: address.port,
    ...(release ?? kernelBuild()),
    controlVersion: kernelControlVersion,
    ...(kernel.upgrade && { upgrade: kernel.upgrade }),
    protocolVersion: kernelProtocolVersion,
    supportedLoomProtocols: [...supportedLoomProtocols],
    supportsLoomUpgrade: true,
    ...(kernel.globalModulesDir && {
      globalModulesDir: kernel.globalModulesDir,
    }),
  };
  const closing = new AbortController();
  function closeListener() {
    closing.abort();
    http.close();
  }
  const { dispatch, control, accepting } = applicationOperations(
    kernel,
    closeListener,
  );

  async function serve(request: IncomingMessage, response: ServerResponse) {
    await opening;
    if (closing.signal.aborted)
      throw new KernelEndpointUnavailableError(
        "execution",
        "Kernel has stopped",
      );
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (request.method === "GET" && url.pathname === "/service")
      return json(response, 200, { ...info, accepting: accepting() });
    const expected = request.headers["if-match"];
    const lifecycle = url.pathname.startsWith(controlPrefix);
    if (
      (lifecycle || expected !== undefined) &&
      expected !== `"${info.instanceId}"`
    )
      return json(response, 412, {
        error: { type: "validation", message: "Kernel instance has changed" },
      });
    const prefix = lifecycle ? controlPrefix : `/v${kernelProtocolVersion}/`;
    if (!url.pathname.startsWith(prefix))
      return json(response, 404, {
        error: { type: "validation", message: "Unknown Kernel protocol route" },
      });
    const method = url.pathname.slice(prefix.length);
    if (!lifecycle && method === "events" && request.method === "GET") {
      const runId = z.uuid().parse(url.searchParams.get("runId"));
      const cursor = z.string().min(1).parse(url.searchParams.get("cursor"));
      const controller = new AbortController();
      response.once("close", () => controller.abort());
      const signal = AbortSignal.any([controller.signal, closing.signal]);
      const fileDeltas = url.searchParams.get("fileDeltas") === "1";
      const stream = kernel.subscribeRunState(runId, {
        cursor,
        signal,
        fileDeltas,
      });
      response.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-store",
      });
      response.flushHeaders();
      for await (const event of stream) {
        if (!response.write(`data: ${JSON.stringify(event)}\n\n`))
          await once(response, "drain", { signal });
      }
      response.end();
      return;
    }
    if (
      request.method !== "POST" ||
      request.headers["content-type"]?.split(";")[0] !== "application/json"
    )
      return json(response, 415, {
        error: { type: "validation", message: "Expected a JSON POST" },
      });
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    let input: unknown;
    try {
      input = JSON.parse(decodeUtf8(Buffer.concat(chunks)));
    } catch {
      throw new LoomError("validation", "Invalid JSON request");
    }
    const result = await (lifecycle ? control : dispatch)(method, input);
    json(response, 200, result);
  }
  return {
    info,
    async close() {
      try {
        await kernel.stop();
      } finally {
        closeListener();
      }
    },
  };
}
