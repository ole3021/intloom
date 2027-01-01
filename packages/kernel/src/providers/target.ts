import { LoomError } from "../errors.ts";
import type { ProviderCatalog, ProviderConnection } from "./contracts.ts";
import { checkSubscriptionTarget } from "./openai/target.ts";
import { zenConnection } from "./zen.ts";

export function checkTarget(
  connection: ProviderConnection,
  source?: ProviderCatalog["providers"][string]["catalog"]["source"],
) {
  const target = new URL(connection.baseUrl);
  if (
    connection.authMethod !== "none" &&
    target.protocol !== "https:" &&
    !["127.0.0.1", "[::1]", "localhost"].includes(target.hostname)
  )
    throw new LoomError(
      "authorization",
      "Authenticated connections require HTTPS or a loopback address",
    );
  const subscription = connection.authMethod === "chatgpt_oauth";
  if (
    source !== undefined &&
    (subscription || zenConnection(connection)) !== (source === "account")
  )
    throw new LoomError(
      "authorization",
      "The connection's authentication method does not match the model catalog source",
    );
  if (subscription) checkSubscriptionTarget(connection);
}
