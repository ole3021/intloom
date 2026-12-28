import {
  publicWebUrl,
  webInputs,
  type WebApi,
  type WebFailure,
  type WebReadInput,
  type WebSearchInput,
  type WebSource,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import { parseToolInput } from "./input.ts";

export interface WebProvider {
  readonly name?: string;
  search(
    input: WebSearchInput & { readonly limit: number },
    signal: AbortSignal,
  ): Promise<
    | WebFailure
    | {
        readonly status: "ok";
        readonly results: readonly WebSource[];
        readonly credits?: number;
      }
  >;
  read(
    input: WebReadInput & { readonly maxChars: number },
    signal: AbortSignal,
  ): Promise<
    | WebFailure
    | {
        readonly status: "ok";
        readonly url: string;
        readonly text: string;
        readonly publishedAt?: string;
        readonly truncated?: boolean;
        readonly credits?: number;
      }
  >;
}

export interface WebOptions {
  readonly provider?: WebProvider | undefined;
  readonly maxRequests?: number | undefined;
  readonly timeoutMs?: number | undefined;
}
export const webOptionsSchema = z.strictObject({
  provider: z
    .custom<WebProvider>(
      (value) =>
        typeof value === "object" &&
        value !== null &&
        (!("name" in value) || typeof value.name === "string") &&
        "search" in value &&
        typeof value.search === "function" &&
        "read" in value &&
        typeof value.read === "function",
    )
    .optional(),
  maxRequests: z.int().min(1).max(1000).optional(),
  timeoutMs: z.int().min(1).max(60000).optional(),
});

function clip(text: string, maxChars: number) {
  if (text.length <= maxChars) return text;
  return Array.from(text.slice(0, maxChars * 2))
    .slice(0, maxChars)
    .join("");
}

export function createWebTools(
  signal: AbortSignal,
  { provider, maxRequests = 20, timeoutMs = 15000 }: WebOptions = {},
): WebApi {
  let requests = 0;
  async function request<T>(
    invoke: (adapter: WebProvider, signal: AbortSignal) => Promise<T>,
  ): Promise<T | WebFailure> {
    signal.throwIfAborted();
    if (!provider) return { status: "not_configured" };
    if (requests >= maxRequests) return { status: "budget_exhausted" };
    requests++;
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), timeoutMs);
    const combined = AbortSignal.any([signal, timeout.signal]);
    try {
      const aborted = new Promise<never>((_, reject) => {
        combined.addEventListener("abort", () => reject(combined.reason), {
          once: true,
        });
      });
      return await Promise.race([aborted, invoke(provider, combined)]);
    } catch {
      signal.throwIfAborted();
      return { status: timeout.signal.aborted ? "timed_out" : "unavailable" };
    } finally {
      clearTimeout(timer);
    }
  }
  function receipt(credits?: number) {
    return {
      status: "ok" as const,
      retrievedAt: new Date().toISOString(),
      ...(provider?.name && { provider: provider.name }),
      ...(credits !== undefined && { credits }),
    };
  }
  return {
    async search(input) {
      const {
        query,
        domains,
        limit = 5,
      } = parseToolInput("web.search", webInputs.search, input);
      const filters = domains?.map((domain) => domain.toLowerCase());
      const result = await request((adapter, signal) =>
        adapter.search(
          { query, limit, ...(filters && { domains: filters }) },
          signal,
        ),
      );
      if (result.status !== "ok") return { status: result.status };
      const results: WebSource[] = [];
      for (const hit of result.results) {
        if (!publicWebUrl.safeParse(hit.url).success) continue;
        const { hostname } = new URL(hit.url);
        if (
          filters &&
          !filters.some(
            (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
          )
        )
          continue;
        results.push({
          title: clip(hit.title, 300),
          snippet: clip(hit.snippet, 2000),
          url: hit.url,
          ...(hit.publishedAt && { publishedAt: clip(hit.publishedAt, 100) }),
        });
        if (results.length === limit) break;
      }
      return { ...receipt(result.credits), results };
    },
    async read(input) {
      const { url, maxChars = 12000 } = parseToolInput(
        "web.read",
        webInputs.read,
        input,
      );
      if (!publicWebUrl.safeParse(url).success)
        return { status: "unsupported_url" };
      const page = new URL(url);
      page.hash = "";
      const result = await request((adapter, signal) =>
        adapter.read({ url: page.href, maxChars }, signal),
      );
      if (result.status !== "ok") return { status: result.status };
      if (!publicWebUrl.safeParse(result.url).success)
        return { status: "invalid_response" };
      if (!result.text.trim()) return { status: "unreadable" };
      const text = clip(result.text, maxChars);
      return {
        ...receipt(result.credits),
        url: result.url,
        ...(result.publishedAt && {
          publishedAt: clip(result.publishedAt, 100),
        }),
        text,
        truncated: !!result.truncated || text.length < result.text.length,
      };
    },
  };
}
