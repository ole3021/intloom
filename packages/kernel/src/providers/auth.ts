import { LoomError } from "../errors.ts";
import type { Model, ProviderConnection } from "./contracts.ts";
import {
  runProvider,
  type ProviderSession,
  type ProviderStatus,
} from "./transport.ts";

export async function providerSession(
  connection: ProviderConnection,
): Promise<ProviderSession> {
  if (connection.authMethod === "none") return { status: "none" };
  return runProvider(connection, { action: "status" });
}

export async function providerStatus(
  connection: ProviderConnection,
): Promise<ProviderStatus> {
  return (await providerSession(connection)).status;
}

export function accountModels(
  connection: ProviderConnection,
): Promise<Model[]> {
  return runProvider(connection, { action: "models" });
}

export async function authorizeProvider(
  connection: ProviderConnection,
  action: "login" | "logout",
  options?: { stdin?: boolean },
): Promise<void> {
  if (connection.authMethod === "none")
    throw new LoomError(
      "validation",
      "This Provider instance uses no authentication",
    );
  if (
    options?.stdin &&
    (action !== "login" || connection.authMethod !== "api_key")
  )
    throw new LoomError(
      "validation",
      "Standard input is only supported for API key login",
    );
  await runProvider(
    connection,
    action === "login"
      ? { action, stdin: options?.stdin === true }
      : { action },
  );
}
