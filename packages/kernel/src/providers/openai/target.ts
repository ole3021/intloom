import { LoomError } from "../../errors.ts";
import type { ProviderConnection } from "../contracts.ts";

export const chatGPTResource = "https://api.openai.com/v1";

export function checkSubscriptionTarget(connection: ProviderConnection) {
  if (
    connection.baseUrl !== chatGPTResource ||
    connection.protocol !== "responses" ||
    connection.organizationId ||
    connection.projectId
  )
    throw new LoomError(
      "authorization",
      "Unsupported ChatGPT subscription target",
    );
}
