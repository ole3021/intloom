import assert from "node:assert/strict";
import { test } from "node:test";
import { tavilyProvider } from "../dist/tools/tavily.js";
import { createWebTools } from "../dist/tools/web.js";
import { runtimeFixture } from "./fixtures/runtime.mjs";

const url = "https://museum.example.org/visit";
const source = {
  title: "Visitor hours",
  url,
  snippet: "Check the current exhibition.",
  publishedAt: "2026-11-03",
};
const page = { status: "ok", text: "周六🖼️ open", url };
const provider = {
  async search() {
    return { status: "ok", results: [source] };
  },
  async read() {
    return page;
  },
};
const fixture = (options = {}) =>
  createWebTools(new AbortController().signal, { provider, ...options });

test("Code can discover and verify a source through an embedded host without a model", async (t) => {
  const requests = [];
  const { kernel, start } = await runtimeFixture(t, {
    runtime: {
      web: {
        provider: {
          async search(input) {
            requests.push(input);
            return provider.search();
          },
          async read(input) {
            requests.push(input);
            return provider.read();
          },
        },
        maxRequests: 2,
      },
    },
    source: `export default {kind:"code",async fn(_,ctx) {
      const search = await ctx.web.search({query:" museum ",domains:["EXAMPLE.ORG"],limit:undefined});
      const read = await ctx.web.read({url:search.results[0].url+"#intro",maxChars:3});
      const limited = await ctx.web.search({query:"more"});
      return {search,read,limited};
    }}`,
  });
  const { runId } = await start();
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
  const { search, read, limited } = result.value;
  assert.deepEqual(search.results, [source]);
  for (const time of [search.retrievedAt, read.retrievedAt])
    assert.equal(new Date(time).toISOString(), time);
  assert.equal(read.text, "周六🖼");
  assert.equal(read.truncated, true);
  assert.equal(read.url, url);
  assert.deepEqual(limited, { status: "budget_exhausted" });
  assert.deepEqual(requests, [
    { query: "museum", domains: ["example.org"], limit: 5 },
    { url, maxChars: 3 },
  ]);
});

test("Agent tools and Code Steps share a host budget in one active Run", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    runtime: { web: { provider, maxRequests: 1 } },
    source: `export default sdk.workflow({inputSchema:sdk.loomInputSchema, outputSchema:z.string()})
      .step("initial",sdk.code({fn:async (_,ctx)=>(await ctx.web.search({query:"museum"})).results[0].url}))
      .step("research",sdk.agent({instructions:"Verify.", tools:[
        sdk.code({name:"verify",description:"Verify hours.",fn:(_,ctx)=>ctx.web.read({url:"${url}"})})
      ]})).build();`,
    async agent(_request, _signal, tool) {
      const response = await tool("verify", {});
      assert.equal(response.status, "succeeded");
      return { text: response.value.status, facts: { model: "offline/test" } };
    },
  });
  const { runId } = await start({ prompt: "Check opening hours" });
  const result = await kernel.waitRun(runId);
  assert.equal(result.value, "budget_exhausted", JSON.stringify(result));
});

test("Tavily uses a fixed host, sends public inputs only and keeps the key out of Code", async (t) => {
  const previous = process.env.TAVILY_API_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.TAVILY_API_KEY;
    else process.env.TAVILY_API_KEY = previous;
  });
  process.env.TAVILY_API_KEY = "fake-host-credential";
  const calls = [];
  t.mock.method(globalThis, "fetch", async (address, init) => {
    calls.push({ address, ...init, body: JSON.parse(init.body) });
    if (address.endsWith("/search"))
      return Response.json({
        results: [
          {
            url,
            title: source.title,
            content: source.snippet,
            published_date: source.publishedAt,
          },
        ],
        usage: { credits: 1 },
        answer: "unused",
      });
    return Response.json({
      results: [
        { url, raw_content: page.text, published_date: source.publishedAt },
      ],
      failed_results: [],
      usage: { credits: 0 },
    });
  });
  const code = `export default {kind:"code",async fn(_,ctx){
    const search=await ctx.web.search({query:"museum",limit:2,domains:["example.org"]});
    const read=await ctx.web.read({url:"${url}"});
    return {search,read,hasKey:!!process.env.TAVILY_API_KEY};
  }}`;
  const { kernel, start } = await runtimeFixture(t, { source: code });
  const { runId } = await start();
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
  assert.deepEqual(result.value.search.results, [source]);
  assert.equal(result.value.search.provider, "tavily");
  assert.equal(result.value.read.provider, "tavily");
  assert.equal(result.value.read.publishedAt, source.publishedAt);
  assert.equal(result.value.search.credits, 1);
  assert.equal(result.value.read.credits, 0);
  assert.equal(result.value.read.text, page.text);
  assert.equal(result.value.hasKey, false);
  assert.doesNotMatch(
    JSON.stringify(await kernel.listHistory(runId)),
    /fake-host-credential/,
  );
  assert.deepEqual(
    calls.map((c) => c.address),
    ["https://api.tavily.com/search", "https://api.tavily.com/extract"],
  );
  for (const call of calls) {
    assert.equal(call.headers.Authorization, "Bearer fake-host-credential");
    assert.equal(call.method, "POST");
    assert.equal(call.redirect, "error");
    assert.ok(call.signal instanceof AbortSignal);
  }
  assert.deepEqual(calls[0].body, {
    query: "museum",
    max_results: 2,
    search_depth: "basic",
    include_published_date: true,
    include_usage: true,
    include_domains: ["example.org"],
    include_domains_mode: "restrict",
  });
  assert.deepEqual(calls[1].body, {
    urls: [url],
    format: "text",
    extract_depth: "basic",
    include_published_date: true,
    include_usage: true,
  });
  const disabled = await runtimeFixture(t, {
    source: code,
    runtime: { web: false },
  });
  const off = await disabled.start();
  assert.deepEqual((await disabled.kernel.waitRun(off.runId)).value, {
    search: { status: "not_configured" },
    read: { status: "not_configured" },
    hasKey: false,
  });
  assert.equal(calls.length, 2);
});

test("validation and URL policy protect the shared allowance before dispatch", async () => {
  const web = fixture({ maxRequests: 1 });
  for (const invalid of [
    { query: " " },
    { query: "x", limit: 11 },
    { query: "x", domains: ["localhost"] },
    { query: "x", domains: ["printer.internal."] },
    { query: "x", domains: ["example.org."] },
    { query: "x", domains: ["10.0.0.1"] },
    { query: "x", apiKey: "test" },
  ])
    await assert.rejects(web.search(invalid), /Invalid web.search input/);
  await assert.rejects(
    web.read({ url, maxChars: 50001 }),
    /Invalid web.read input/,
  );
  for (const address of [
    "file:///etc/hosts",
    "http://localhost/",
    "https://printer.internal./",
    "http://intranet.local",
    "http://abc.internal/",
    "https://10.1.1.1",
    "http://[::1]",
    "http://0x7f000001",
    "http://u:p@example.com",
    "https://example.com:9443/",
  ])
    assert.deepEqual(await web.read({ url: address }), {
      status: "unsupported_url",
    });
  assert.deepEqual(
    (await Promise.all([web.search({ query: "x" }), web.read({ url })])).map(
      (r) => r.status,
    ),
    ["ok", "budget_exhausted"],
  );
});

test("search results obey URL, domain, text and result limits", async () => {
  const web = fixture({
    provider: {
      ...provider,
      async search() {
        return {
          status: "ok",
          results: [
            { ...source, url: "https://notexample.org/" },
            { ...source, url: "https://test@example.org/" },
            { ...source, url: "https://localhost" },
            { ...source, snippet: "😀".repeat(3000) },
            source,
          ],
        };
      },
    },
  });
  const hit = await web.search({
    query: "museum",
    domains: ["example.org"],
    limit: 1,
  });
  assert.deepEqual(hit.results, [{ ...source, snippet: "😀".repeat(2000) }]);
});

test("internationalized top-level domains survive discovery and page reading", async () => {
  const address = "https://参观.例子.中国/须知";
  const link = new URL(address);
  const domain = new URL("https://例子.中国").hostname;
  const calls = [];
  const web = fixture({
    maxRequests: 2,
    provider: {
      async search() {
        return {
          status: "ok",
          results: [
            { ...source, url: "https://其他.中国/" },
            { ...source, url: address },
          ],
        };
      },
      async read({ url }) {
        calls.push(url);
        return { ...page, url };
      },
    },
  });
  const hits = await web.search({ query: "参观须知", domains: [domain] });
  assert.deepEqual(hits.results, [{ ...source, url: address }]);
  for (const invalid of [
    "ftp://例子.中国",
    "https://user@例子.中国",
    "https://例子.中国:8080/",
    "https://例子.local",
    "https://例子.中国.",
    "https://example.a",
  ])
    assert.deepEqual(await web.read({ url: invalid }), {
      status: "unsupported_url",
    });
  const read = await web.read({ url: `${hits.results[0].url}#时间` });
  assert.equal(read.status, "ok");
  assert.equal(read.url, link.href);
  assert.deepEqual(calls, [link.href]);
});

test("failed reads and malformed or oversize responses never leak provider diagnostics", async () => {
  for (const [reply, status] of [
    [new Response("secret", { status: 401 }), "access_denied"],
    [new Response("secret", { status: 429 }), "rate_limited"],
    [new Response("secret", { status: 432 }), "quota_exceeded"],
    [new Response("secret", { status: 433 }), "quota_exceeded"],
    [new Response("secret", { status: 500 }), "unavailable"],
    [new Response("not JSON"), "invalid_response"],
    [new Response("x".repeat(2 * 1024 * 1024 + 1)), "too_large"],
    [Response.json({ results: [{}] }), "invalid_response"],
    [
      Response.json({
        results: [],
        failed_results: [{ url, error: "secret" }],
      }),
      "unreadable",
    ],
    [
      Response.json({
        results: [{ url, raw_content: " " }],
        failed_results: [],
      }),
      "unreadable",
    ],
    [
      Response.json({
        results: [{ url: "http://localhost", raw_content: "secret" }],
        failed_results: [],
      }),
      "invalid_response",
    ],
  ]) {
    const web = fixture({
      provider: tavilyProvider("demo", async () => reply),
    });
    assert.deepEqual(await web.read({ url }), { status });
  }
  const unavailable = fixture({
    provider: tavilyProvider("demo", async () => {
      throw new Error("secret");
    }),
  });
  assert.deepEqual(await unavailable.search({ query: "museum" }), {
    status: "unavailable",
  });
});

test("timeouts abort the provider and Run cancellation stays cancellation", async () => {
  const signals = [];
  const slow = {
    ...provider,
    read: (_, signal) => {
      signals.push(signal);
      return new Promise(() => {});
    },
  };
  const controller = new AbortController();
  const web = createWebTools(controller.signal, {
    provider: slow,
    timeoutMs: 10,
  });
  assert.deepEqual(await web.read({ url }), { status: "timed_out" });
  assert.equal(signals[0].aborted, true);
  const cancelled = web.read({ url });
  controller.abort(new Error("stop"));
  await assert.rejects(cancelled, /stop/);
  assert.equal(signals[1].aborted, true);
});

test("cancelling a Run aborts a pending page read", {
  timeout: 10_000,
}, async (t) => {
  const started = Promise.withResolvers();
  const { kernel, start } = await runtimeFixture(t, {
    runtime: {
      web: {
        provider: {
          ...provider,
          read(_, signal) {
            started.resolve(signal);
            return new Promise((_, reject) =>
              signal.addEventListener("abort", () => reject(signal.reason), {
                once: true,
              }),
            );
          },
        },
      },
    },
    source: `export default {kind:"code", fn: (input, ctx) => ctx.web.read({ url: input.prompt }) };`,
  });
  const { runId } = await start({ prompt: url });
  const signal = await started.promise;
  assert.equal(signal.aborted, false);
  await kernel.cancelRun(runId);
  const result = await kernel.waitRun(runId);
  assert.equal(signal.aborted, true);
  assert.equal(result.execution.status, "cancelled");
  assert.equal(Object.hasOwn(result, "value"), false);
});
