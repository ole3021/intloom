import { once } from "node:events";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { LoomError, toErrorData } from "../errors.ts";
import { agentToolResultSchema } from "../executions/contracts.ts";
import {
  connectionSchema,
  type Model,
  type ProviderConnection,
} from "./contracts.ts";
import { checkTarget } from "./target.ts";
import { credentials, storageFailure } from "./credentials.ts";
import { generate } from "./inference.ts";
import { listZenModels } from "./zen.ts";
import type { ProviderJob, ProviderReply } from "./transport.ts";

let secret: string | undefined;
function send(reply: ProviderReply) {
  // A compatible gateway can echo request headers in a success body.
  if (
    secret &&
    JSON.stringify(reply).includes(JSON.stringify(secret).slice(1, -1))
  )
    throw new LoomError("execution", "Unsafe Provider response");
  process.send?.(reply);
}

async function dispatch(connection: ProviderConnection, job: ProviderJob) {
  checkTarget(connection, job.action === "models" ? "account" : undefined);
  let loadModels: ((access: string) => Promise<Model[]>) | undefined;
  if (connection.projectKey) {
    const { directory, variable } = connection.projectKey;
    const file = join(directory, ".env");
    try {
      if ((await lstat(file)).isFile()) {
        const values = parseEnv(await readFile(file, "utf8"));
        if (Object.hasOwn(values, variable)) secret = values[variable]?.trim();
      }
    } catch {
      // Do not expose credential file contents in diagnostics.
    }
    if (job.action === "status")
      return {
        status: secret ? ("authorized" as const) : ("required" as const),
      };
    if (job.action === "models" && connection.authMethod === "api_key")
      loadModels = listZenModels;
    if (!secret || (job.action !== "generate" && !loadModels))
      throw new LoomError(
        "authorization",
        `Missing or unreadable ${variable} in project .env`,
      );
  } else if (connection.authMethod !== "none") {
    try {
      const store = await credentials(connection);
      switch (job.action) {
        case "status":
          return store.session();
        case "login":
          if (!job.stdin) {
            const address = new URL(connection.baseUrl).href;
            process.stderr.write(
              `${[
                `${connection.type}/${connection.instance} · ${connection.protocol} · ${address}`,
                ...(connection.organizationId
                  ? [`Organization: ${connection.organizationId}`]
                  : []),
                ...(connection.projectId
                  ? [`Project: ${connection.projectId}`]
                  : []),
              ].join("\n")}\n`,
            );
          }
          await store.login(job.stdin);
          return undefined;
        case "logout":
          await store.logout();
          return undefined;
        default:
          secret = await store.token();
          loadModels = store.models;
      }
    } catch (error) {
      if (job.action === "status") return { status: "unavailable" as const };
      if (error instanceof LoomError) throw error;
      if (connection.authMethod === "api_key") throw storageFailure();
      throw new LoomError(
        "authorization",
        "Provider authorization failed. Check secure storage, network access and account registration.",
      );
    }
  }
  send({ kind: "ready" });
  if (job.action === "models" && secret && loadModels)
    return loadModels(secret);
  if (job.action !== "generate")
    throw new LoomError(
      "validation",
      "Provider operation requires authentication",
    );
  return generate(
    connection,
    job.ref,
    job.request,
    secret,
    async (name, input) => {
      send({ kind: "tool", name, input });
      const [result] = await once(process, "message");
      return agentToolResultSchema.parse(result);
    },
    (facts) => send({ kind: "receipt", facts }),
    () => send({ kind: "request" }),
  );
}

process.once("disconnect", () => process.exit(0));
process.once(
  "message",
  async ({
    connection,
    job,
  }: {
    connection: ProviderConnection;
    job: ProviderJob;
  }) => {
    try {
      const result = await dispatch(connectionSchema.parse(connection), job);
      send({ kind: "done", result });
    } catch (cause) {
      const error =
        cause instanceof LoomError
          ? cause
          : new LoomError(
              "execution",
              job.action === "models"
                ? "Unable to load Provider account models"
                : "Provider request failed. Check the connection, model and response format.",
            );
      process.send?.({ kind: "error", error: toErrorData(error) });
    }
  },
);
