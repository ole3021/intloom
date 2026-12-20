import { LoomError } from "../errors.ts";

export async function providerRequest(
  endpoint: string,
  token: string | undefined,
  options: RequestInit,
) {
  const headers = new Headers(options.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(endpoint, {
    ...options,
    headers,
    redirect: "error",
  });
  if (response.ok) return response;
  if (response.status === 401 || response.status === 403)
    throw new LoomError(
      "authorization",
      "Provider denied access. Check the account and authorize this instance again.",
    );
  throw new LoomError(
    "execution",
    `Provider request failed (HTTP ${response.status})`,
  );
}
