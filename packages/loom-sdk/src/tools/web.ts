import { z } from "zod";

const publicDomain = z
  .hostname()
  .refine(
    (host) =>
      host.includes(".") &&
      !host.endsWith(".") &&
      !/(^|\.)(localhost|local|lan|internal|localdomain|home\.arpa|onion|invalid|\d+)$/i.test(
        host,
      ),
  );

export const webInputs = {
  search: z.strictObject({
    query: z.string().trim().min(1).max(400),
    limit: z.int().min(1).max(10).optional(),
    domains: z.array(publicDomain).min(1).max(10).readonly().optional(),
  }),
  read: z.strictObject({
    url: z.string().trim().min(1).max(4096),
    maxChars: z.int().min(1).max(50000).optional(),
  }),
};

export const publicWebUrl = z
  .url({
    protocol: z.regexes.httpProtocol,
    // URL gives us ASCII labels. Internationalized suffixes use xn--.
    hostname: /\.(?:[a-z]{2,}|xn--[a-z0-9-]+)$/i,
  })
  .max(4096)
  .refine((value) => {
    const url = URL.parse(value);
    return (
      !!url &&
      !url.username &&
      !url.password &&
      !url.port &&
      publicDomain.safeParse(url.hostname).success
    );
  });

export type WebSearchInput = Readonly<z.infer<typeof webInputs.search>>;
export type WebReadInput = Readonly<z.infer<typeof webInputs.read>>;

export type WebSource = {
  readonly url: string;
  readonly title: string;
  readonly snippet: string;
  readonly publishedAt?: string;
};
export type WebFailure = {
  readonly status:
    | "not_configured"
    | "budget_exhausted"
    | "unsupported_url"
    | "access_denied"
    | "rate_limited"
    | "quota_exceeded"
    | "unreadable"
    | "too_large"
    | "timed_out"
    | "unavailable"
    | "invalid_response";
};

type WebReceipt = {
  readonly status: "ok";
  readonly retrievedAt: string;
  readonly provider?: string;
  readonly credits?: number;
};

export type WebSearchResult =
  | WebFailure
  | (WebReceipt & { readonly results: readonly WebSource[] });

export type WebReadResult =
  | WebFailure
  | (WebReceipt & {
      readonly url: string;
      readonly publishedAt?: string;
      readonly text: string;
      readonly truncated: boolean;
    });

export interface WebApi {
  search(input: WebSearchInput): Promise<WebSearchResult>;
  read(input: WebReadInput): Promise<WebReadResult>;
}
