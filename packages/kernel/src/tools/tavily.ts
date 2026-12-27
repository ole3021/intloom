import { z } from "zod";
import type { WebFailure } from "@intloom/loom-sdk/framework";
import type { WebProvider } from "./web.ts";

const usage = z.object({ credits: z.number().nonnegative() }).optional();
const search = z.object({
  results: z.array(
    z.object({
      url: z.string(),
      title: z.string(),
      content: z.string(),
      published_date: z.string().nullish(),
    }),
  ),
  usage,
});
const extract = z.object({
  results: z
    .array(z.object({ url: z.string(), raw_content: z.string() }))
    .max(1),
  failed_results: z.array(z.unknown()),
  usage,
});

export function tavilyProvider(
  apiKey: string,
  send: typeof fetch = fetch,
): WebProvider {
  async function post<T>(
    path: "search" | "extract",
    schema: z.ZodType<T>,
    payload: unknown,
    signal: AbortSignal,
  ): Promise<WebFailure | { status: "ok"; data: T }> {
    const response = await send(`https://api.tavily.com/${path}`, {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 429) return { status: "rate_limited" };
      if ([401, 403, 432, 433].includes(response.status))
        return { status: "access_denied" };
      return { status: "unavailable" };
    }
    if (!response.body) return { status: "invalid_response" };
    const decoder = new TextDecoder();
    let bytes = 0;
    let raw = "";
    for await (const chunk of response.body) {
      bytes += chunk.byteLength;
      if (bytes > 2 * 1024 * 1024) return { status: "invalid_response" };
      raw += decoder.decode(chunk, { stream: true });
    }
    try {
      return {
        status: "ok",
        data: schema.parse(JSON.parse(raw + decoder.decode())),
      };
    } catch {
      return { status: "invalid_response" };
    }
  }
  return {
    async search({ query, limit, domains }, signal) {
      const result = await post(
        "search",
        search,
        {
          query,
          max_results: limit,
          search_depth: "basic",
          include_published_date: true,
          include_usage: true,
          ...(domains && {
            include_domains: domains,
            include_domains_mode: "restrict",
          }),
        },
        signal,
      );
      if (result.status !== "ok") return result;
      return {
        status: "ok",
        results: result.data.results.map(
          ({ title, url, content, published_date }) => ({
            title,
            url,
            snippet: content,
            ...(published_date && { publishedAt: published_date }),
          }),
        ),
        ...result.data.usage,
      };
    },
    async read({ url }, signal) {
      const result = await post(
        "extract",
        extract,
        {
          urls: [url],
          format: "text",
          extract_depth: "basic",
          include_usage: true,
        },
        signal,
      );
      if (result.status !== "ok") return result;
      const page = result.data.results[0];
      if (!page?.raw_content.trim() || result.data.failed_results.length > 0)
        return { status: "unavailable" };
      return {
        status: "ok",
        url: page.url,
        text: page.raw_content,
        ...result.data.usage,
      };
    },
  };
}
