import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import { LoomError } from "../../errors.ts";
import { chatGPTResource as resource } from "./target.ts";

const issuer = "https://auth.openai.com";
const accounts = `${issuer}/api/accounts`;
const direct = "chatgpt.tokens.use.direct";
const dynamic = "dynamic_agent_client";
const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
const tokensSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  token_type: z.string().regex(/^bearer$/i),
  scope: z.string().optional(),
  id_token: z.string().optional(),
  expires_in: z.int().positive(),
});
export const registrationSchema = z.object({
  clientId: z.string().min(1),
  subject: z.string().min(1),
  loginId: z.uuid().optional(),
  session: z
    .object({
      access: z.string().min(1),
      refresh: z.string().min(1),
      expires: z.number(),
      scopes: z.array(z.string()),
    })
    .optional(),
});
export type Registration = z.infer<typeof registrationSchema>;

async function exchange(
  clientId: string,
  params: Record<string, string>,
  priorScopes?: string[],
) {
  const response = await fetch(`${accounts}/oauth/token`, {
    method: "POST",
    body: new URLSearchParams({ ...params, client_id: clientId, resource }),
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok)
    throw new LoomError(
      "authorization",
      "ChatGPT authorization failed. Sign in to this account again.",
    );
  const tokens = tokensSchema.parse(await response.json());
  const scopes = tokens.scope?.split(/\s+/) ?? priorScopes;
  if (!scopes?.includes(direct))
    throw new LoomError(
      "authorization",
      "ChatGPT plan usage permission was not granted",
    );
  return {
    idToken: tokens.id_token,
    session: {
      access: tokens.access_token,
      refresh: tokens.refresh_token,
      expires: Date.now() + tokens.expires_in * 1000,
      scopes,
    },
  };
}

export async function renew(registration: Registration) {
  const { session, clientId } = registration;
  if (!session)
    throw new LoomError(
      "authorization",
      "Continue with ChatGPT to authorize this connection",
    );
  const { session: replacement } = await exchange(
    clientId,
    { grant_type: "refresh_token", refresh_token: session.refresh },
    session.scopes,
  );
  return replacement;
}

export async function revoke(registration: Registration) {
  if (!registration.session) return true;
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(`${accounts}/oauth/revoke`, {
      method: "POST",
      body: new URLSearchParams({
        client_id: registration.clientId,
        token: registration.session.refresh,
        token_type_hint: "refresh_token",
      }),
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    }).catch(() => undefined);
    if (response?.status === 200) return true;
    if (response && response.status < 500) return false;
    if (attempt === 0) await delay(500);
  }
  return false;
}

async function launchBrowser(authorize: URL) {
  process.stderr.write("Continue with ChatGPT in your system browser.\n");
  await new Promise<void>((resolve, reject) => {
    const browser = spawn(
      process.platform === "darwin" ? "/usr/bin/open" : "/usr/bin/xdg-open",
      [authorize.href],
      { stdio: "ignore" },
    );
    const failed = () =>
      reject(
        new LoomError(
          "authorization",
          "Unable to open the system browser for ChatGPT sign-in",
        ),
      );
    browser.once("error", failed);
    browser.once("exit", (code) => (code === 0 ? resolve() : failed()));
    browser.unref();
  });
}

export async function signIn(
  host: string,
  prior?: Registration,
  openBrowser = launchBrowser,
): Promise<Registration> {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const nonce = randomBytes(32).toString("base64url");
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  let timer: NodeJS.Timeout | undefined;
  try {
    const address = server.address();
    if (!address || typeof address === "string")
      throw new LoomError(
        "authorization",
        "ChatGPT callback listener unavailable",
      );
    const redirect = new URL(`http://127.0.0.1:${address.port}/auth/callback`);
    const authorize = new URL(`${accounts}/authorize`);
    authorize.search = new URLSearchParams({
      client_id: prior?.clientId ?? dynamic,
      ext_agent_host_id: host,
      ...(!prior && { agent_name_hint: "Intloom" }),
      response_type: "code",
      redirect_uri: redirect.href,
      scope: `openid profile email offline_access resource.invoke ${direct}`,
      resource,
      state,
      nonce,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    }).toString();
    const result = await new Promise<{ code: string; clientId: string }>(
      (resolve, reject) => {
        timer = setTimeout(
          () =>
            reject(new LoomError("authorization", "ChatGPT sign-in timed out")),
          300000,
        );
        server.on("request", (req, res) => {
          const url = new URL(req.url ?? "/", redirect);
          res.setHeader("cache-control", "no-store");
          res.setHeader("referrer-policy", "no-referrer");
          res.setHeader("content-type", "text/plain; charset=utf-8");
          const q = url.searchParams;
          if (
            req.method !== "GET" ||
            req.headers.host !== redirect.host ||
            url.pathname !== redirect.pathname ||
            q.get("state") !== state
          ) {
            res.writeHead(400).end("Invalid sign-in request.");
            return;
          }
          const clientId = q.get("client_id") ?? prior?.clientId,
            code = q.get("code");
          if (
            q.has("error") ||
            !code ||
            !clientId ||
            clientId === dynamic ||
            (prior && clientId !== prior.clientId) ||
            (q.has("iss") && q.get("iss") !== issuer)
          ) {
            res
              .writeHead(400)
              .end("Sign-in was not completed. Return to Intloom.");
            reject(
              new LoomError(
                "authorization",
                "ChatGPT sign-in cancelled or registration invalid",
              ),
            );
            return;
          }
          res.end("Return to Intloom to finish signing in.");
          resolve({ code, clientId });
        });
        openBrowser(authorize).catch(reject);
      },
    );
    const { clientId, code } = result;
    const { idToken, session } = await exchange(clientId, {
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: redirect.href,
    });
    if (!idToken)
      throw new LoomError("authorization", "Missing ChatGPT account identity");
    const { payload } = await jwtVerify(idToken, jwks, {
      issuer,
      audience: clientId,
      algorithms: ["RS256"],
      requiredClaims: ["sub", "exp", "nonce"],
    });
    if (
      payload.nonce !== nonce ||
      !payload.sub ||
      (prior && payload.sub !== prior.subject)
    )
      throw new LoomError(
        "authorization",
        "ChatGPT account identity did not match this registration",
      );
    return { clientId, subject: payload.sub, loginId: randomUUID(), session };
  } finally {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections();
  }
}
