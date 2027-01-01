import { createHash } from "node:crypto";
import { z } from "zod";
import { LoomError } from "../errors.ts";
import type { ProviderConnection } from "./contracts.ts";
import { registrationSchema } from "./openai/oauth.ts";
import { subscriptionSession } from "./openai/session.ts";
import type { ProviderSession } from "./transport.ts";
import { listZenModels, zenConnection } from "./zen.ts";

const stored = z.object({
  binding: z.string(),
  credential: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("api_key"), key: z.string().min(1) }),
    z.object({
      kind: z.literal("chatgpt_oauth"),
      registration: registrationSchema,
    }),
  ]),
});
type Credential = z.infer<typeof stored>["credential"];
export interface SecretEntry {
  getPassword(): string | null;
  setPassword(value: string): void;
  deleteCredential(): boolean;
}

function identifier(...parts: (string | undefined)[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

async function readKey(pipe: boolean, input: NodeJS.ReadStream) {
  if (pipe && input.isTTY)
    throw new LoomError(
      "validation",
      "Pipe the key to standard input, or use interactive login",
    );
  if (!pipe && !input.isTTY)
    throw new LoomError(
      "validation",
      "API key login needs a terminal or a pipe to standard input",
    );
  if (!pipe) {
    input.setRawMode(true);
    process.stderr.write("API key (hidden): ");
  }
  let value = "";
  try {
    input.setEncoding("utf8");
    for await (const chunk of input.iterator({ destroyOnReturn: false })) {
      if (pipe) {
        value += chunk;
        continue;
      }
      for (const character of String(chunk)) {
        if (character === "\r" || character === "\n") return value.trim();
        if (character === "\u0003" || character === "\u0004")
          throw new LoomError("cancelled", "Provider login cancelled");
        if (character === "\b" || character === "\u007f")
          value = value.slice(0, -1);
        else value += character;
      }
    }
    return value.trim();
  } finally {
    if (!pipe) {
      input.setRawMode(false);
      process.stderr.write("\n");
    }
  }
}

export const storageFailure = () =>
  new LoomError(
    "authorization",
    "System credential storage is unavailable. Check the unlocked macOS Keychain or Linux Secret Service and installed optional dependencies.",
  );

export async function credentials(connection: ProviderConnection) {
  let Entry: typeof import("@napi-rs/keyring").Entry;
  try {
    ({ Entry } = await import("@napi-rs/keyring"));
    return sessionStore(
      connection,
      (account) =>
        new Entry("IntLoom Provider", account, {
          linux: { store: "secret-service" },
        }),
    );
  } catch {
    throw storageFailure();
  }
}

export function sessionStore(
  c: ProviderConnection,
  open: (account: string) => SecretEntry,
) {
  const entry = open(identifier(c.dataDir, c.type, c.instance));
  // Check the approved destination and billing scope against the protected
  // record for this connection, independently of its editable settings.
  const binding = identifier(
    c.authMethod,
    c.baseUrl,
    c.organizationId,
    c.projectId,
  );
  function read() {
    const raw = entry.getPassword();
    if (!raw) return;
    const row = stored.parse(JSON.parse(raw));
    if (row.binding === binding && row.credential.kind === c.authMethod)
      return row.credential;
  }
  function save(credential: Credential) {
    entry.setPassword(JSON.stringify({ binding, credential }));
  }

  if (c.authMethod === "chatgpt_oauth") {
    return subscriptionSession({
      host: () => open(identifier(c.dataDir)),
      read() {
        const prior = read();
        return prior?.kind === "chatgpt_oauth" ? prior.registration : undefined;
      },
      save: (registration) => save({ kind: "chatgpt_oauth", registration }),
    });
  }

  const zen = zenConnection(c);
  return {
    models: zen ? listZenModels : undefined,
    session(): ProviderSession {
      const current = read();
      if (current?.kind !== "api_key") return { status: "required" };
      return {
        status: "authorized",
        ...(zen && { accountKey: identifier(binding, current.key) }),
      };
    },
    async login(pipe: boolean, input = process.stdin) {
      const key = await readKey(pipe, input);
      if (!/^[!-~]+$/.test(key))
        throw new LoomError("validation", "Expected one nonempty API key");
      save({ kind: "api_key", key });
    },
    async logout() {
      if (read()) entry.deleteCredential();
    },
    async token() {
      const current = read();
      if (current?.kind === "api_key") return current.key;
      throw new LoomError(
        "authorization",
        "Authorize this connection before use",
      );
    },
  };
}
