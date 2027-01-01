import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { createProviderAdapter } from "../dist/providers/adapter.js";
import {
  accountModels,
  authorizeProvider,
  providerSession,
  providerStatus,
} from "../dist/providers/auth.js";
import { checkTarget } from "../dist/providers/target.js";
import { connectionFor } from "../dist/providers/catalog.js";
import { sessionStore } from "../dist/providers/credentials.js";
import { generate } from "../dist/providers/inference.js";
import { listAccountModels } from "../dist/providers/openai/models.js";
import { signIn } from "../dist/providers/openai/oauth.js";
import { subscriptionSession } from "../dist/providers/openai/session.js";
import { chatGPTResource as resource } from "../dist/providers/openai/target.js";

const ref = {
  type: "openai_compatible",
  instance: "local",
  model: "team/review-v2",
};
const connection = {
  dataDir: "/fixture",
  type: ref.type,
  instance: ref.instance,
  authMethod: "none",
  protocol: "responses",
  baseUrl: "http://127.0.0.1:8080/v1",
};
const request = { instructions: "Return a number.", prompt: "Read the value." };
const tool = {
  name: "value",
  description: "Read the value",
  parameters: { type: "object", properties: {}, additionalProperties: false },
};
const signal = new AbortController().signal;
const fn = { name: tool.name, arguments: "{}" };
function message(text, phase = "final_answer") {
  return {
    type: "message",
    role: "assistant",
    phase,
    content: [{ type: "output_text", text }],
  };
}

async function fixture(t, handler) {
  const requests = [];
  const server = createServer(async (req, res) => {
    let data = "";
    for await (const chunk of req) data += chunk;
    requests.push({
      path: req.url,
      auth: req.headers.authorization,
      body: JSON.parse(data),
    });
    handler(res, requests.length);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return {
    requests,
    connection: {
      ...connection,
      baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
    },
  };
}

test("Provider subprocess runs a stateless Responses tool round and reports only the final answer", async (t) => {
  const first = [
    { type: "reasoning", encrypted_content: "reasoning data" },
    { type: "function_call", call_id: "call", ...fn },
  ];
  const { requests, connection } = await fixture(t, (res, i) => {
    res.end(
      JSON.stringify({
        model: "routed-model",
        reasoning: { effort: "medium" },
        status: "completed",
        output:
          i === 1
            ? first
            : [message("Ignore this.", "commentary"), message("4")],
        usage: {
          input_tokens: 3,
          output_tokens: 2,
          total_tokens: 5,
          output_tokens_details: { reasoning_tokens: i },
        },
      }),
    );
  });
  assert.equal(await providerStatus(connection), "none");
  assert.deepEqual(await providerSession(connection), { status: "none" });
  const receipts = [];
  const adapter = createProviderAdapter(connection, {
    ...ref,
    options: { reasoningEffort: "high" },
  });
  const result = await adapter(
    { ...request, tools: [tool] },
    signal,
    async (name, input) => {
      assert.equal(name, "value");
      assert.deepEqual(input, {});
      return { status: "succeeded", value: 4 };
    },
    (facts) => receipts.push(facts),
  );
  assert.equal(requests.length, 2);
  for (const { path, body, auth } of requests) {
    assert.equal(path, "/v1/responses");
    assert.equal(auth, undefined);
    assert.equal(body.store, false);
    assert.equal(body.model, ref.model);
    assert.equal(body.instructions, request.instructions);
    assert.deepEqual(body.reasoning, { effort: "high" });
    assert.deepEqual(body.tools, [
      { type: "function", ...tool, strict: false },
    ]);
  }
  assert.deepEqual(requests[1].body.input.slice(1), [
    ...first,
    { type: "function_call_output", call_id: "call", output: "4" },
  ]);
  assert.deepEqual(result, {
    text: "4",
    facts: {
      model: "routed-model",
      reportedEffort: "medium",
      usage: {
        inputTokens: 6,
        outputTokens: 4,
        reasoningTokens: 3,
        totalTokens: 10,
      },
    },
  });
  assert.deepEqual(
    receipts.map((r) => r.usage.totalTokens),
    [5, 5],
  );
  assert.deepEqual(
    receipts.map((r) => r.usage.reasoningTokens),
    [1, 2],
  );
});

for (const protocol of ["responses", "chat_completions"]) {
  test(`${protocol} sends all five tool results to the sixth model request`, async (t) => {
    const { connection, requests } = await fixture(t, (res, i) => {
      const id = `read-${i}`;
      if (protocol === "responses") {
        const output =
          i <= 5
            ? [{ type: "function_call", call_id: id, ...fn }]
            : [message("Done")];
        return res.end(JSON.stringify({ output }));
      }
      const choice =
        i <= 5
          ? {
              finish_reason: "tool_calls",
              message: { tool_calls: [{ id, type: "function", function: fn }] },
            }
          : { finish_reason: "stop", message: { content: "Done" } };
      res.end(JSON.stringify({ choices: [choice] }));
    });
    const adapter = createProviderAdapter({ ...connection, protocol }, ref);
    let calls = 0;
    const result = await adapter(
      { ...request, tools: [tool] },
      signal,
      async () => ({ status: "succeeded", value: ++calls }),
    );
    assert.equal(result.text, "Done");
    assert.equal(requests.length, 6);
    assert.equal(calls, 5);
    const { input, messages } = requests.at(-1).body;
    const results = input
      ? input
          .filter((item) => item.type === "function_call_output")
          .map((item) => item.output)
      : messages
          .filter((item) => item.role === "tool")
          .map((item) => item.content);
    assert.deepEqual(results, ["1", "2", "3", "4", "5"]);
  });
}

test("a Provider cannot start a tool round without a matching declaration", async (t) => {
  const { connection, requests } = await fixture(t, (res) =>
    res.end(
      JSON.stringify({
        output: [{ type: "function_call", call_id: "a", ...fn }],
      }),
    ),
  );
  const adapter = createProviderAdapter(connection, ref);
  for (const input of [
    request,
    { ...request, tools: [{ ...tool, name: "other" }] },
  ]) {
    await assert.rejects(adapter(input, signal), /unknown tool/);
  }
  assert.equal(requests.length, 2);
});

test("a tool sequence needs complete counts and a consistent reported level", async (t) => {
  let rounds;
  const { connection } = await fixture(t, (res) => {
    const [level, tokens] = rounds.shift();
    res.end(
      JSON.stringify({
        reasoning: { effort: level },
        usage: { output_tokens_details: { reasoning_tokens: tokens } },
        output: rounds.length
          ? [{ type: "function_call", call_id: String(rounds.length), ...fn }]
          : [message("OK")],
      }),
    );
  });
  const adapter = createProviderAdapter(connection, ref);
  for (const [sequence, expected] of [
    [
      [
        ["low", 1],
        ["high", 2],
        ["high", 0],
      ],
      { usage: { reasoningTokens: 3 } },
    ],
    [
      [
        ["high", 2],
        ["high", null],
        ["high", 1],
      ],
      { reportedEffort: "high" },
    ],
    [
      [
        [null, 0],
        ["low", 0],
      ],
      { usage: { reasoningTokens: 0 } },
    ],
    [
      [
        ["high", 3],
        [null, null],
      ],
      {},
    ],
    [[["not a level", -2]], {}],
    [[["none", 0]], { reportedEffort: "none", usage: { reasoningTokens: 0 } }],
  ]) {
    rounds = [...sequence];
    const receipts = [];
    const result = await adapter(
      { ...request, tools: [tool] },
      signal,
      async () => ({ status: "succeeded", value: 4 }),
      (receipt) => receipts.push(receipt),
    );
    assert.deepEqual(result.facts, { model: ref.model, ...expected });
    assert.equal(receipts.length, sequence.length);
  }
});

test("Chat Completions preserves reasoning, serial tool calls, rejection and unknown usage", async (t) => {
  const toolCalls = ["a", "b"].map((id) => ({
    id,
    type: "function",
    function: fn,
  }));
  const { requests, connection } = await fixture(t, (res, i) => {
    const result =
      i === 1
        ? {
            finish_reason: "tool_calls",
            message: {
              role: "assistant",
              reasoning_content: "reason",
              content: null,
              tool_calls: toolCalls,
            },
          }
        : { finish_reason: "stop", message: { content: "ok" } };
    res.end(JSON.stringify({ choices: [result] }));
  });
  const adapter = createProviderAdapter(
    { ...connection, protocol: "chat_completions" },
    { ...ref, options: { reasoningEffort: "none" } },
  );
  let n = 0;
  const result = await adapter(
    { ...request, tools: [tool] },
    signal,
    async () => (++n === 1 ? { status: "rejected" } : { status: "succeeded" }),
  );
  assert.deepEqual(result, { text: "ok", facts: { model: ref.model } });
  assert.equal(n, 2);
  assert.equal(requests[0].path, "/v1/chat/completions");
  const body = requests[1].body;
  assert.equal(body.messages[2].reasoning_content, "reason");
  assert.deepEqual(body.messages.slice(3), [
    {
      role: "tool",
      tool_call_id: "a",
      content: JSON.stringify({ error: "Invalid tool arguments" }),
    },
    { role: "tool", tool_call_id: "b", content: JSON.stringify({ ok: true }) },
  ]);
  assert.deepEqual(
    requests.map(({ body }) => body.reasoning_effort),
    ["none", "none"],
  );
  assert.deepEqual(body.tools, [{ type: "function", function: tool }]);
});

test("Provider delivers a full response larger than the IPC write buffer", async (t) => {
  const answer = "z".repeat(1024 * 1024);
  const { connection } = await fixture(t, (res) =>
    res.end(JSON.stringify({ status: "completed", output: [message(answer)] })),
  );
  const result = await createProviderAdapter(connection, ref)(request, signal);
  assert.equal(result.text.length, answer.length);
});

test("No secret-bearing provider failure details or redirected requests reach the caller", async (t) => {
  const { requests, connection } = await fixture(t, (res, i) => {
    if (i === 1) res.writeHead(307, { location: "/other" }).end();
    else if (i === 2) res.writeHead(401).end("PRIVATE DETAIL");
    else
      res.end(
        JSON.stringify({
          status: "incomplete",
          output: [message("PRIVATE DETAIL")],
          usage: { input_tokens: 10 },
        }),
      );
  });
  const adapter = createProviderAdapter(connection, ref);
  await assert.rejects(adapter(request, signal), /Provider request failed/);
  await assert.rejects(
    adapter(request, signal),
    (error) =>
      error.type === "authorization" &&
      error.message.includes("credentials for this connection") &&
      !JSON.stringify(error).includes("PRIVATE DETAIL"),
  );
  const receipts = [];
  await assert.rejects(
    adapter(request, signal, undefined, (facts) => receipts.push(facts)),
    /response did not complete/,
  );
  assert.ok(Number.isInteger(receipts[0].modelMs));
  assert.deepEqual(
    receipts.map(({ modelMs: _, ...rest }) => rest),
    [{ model: ref.model, usage: { inputTokens: 10 } }],
  );
  assert.equal(requests.length, 3);
  assert.ok(
    requests.every((r) => r.path === "/v1/responses" && !r.body.reasoning),
  );
});

test("Aborting a Provider after five tool rounds kills the pending HTTP request and keeps receipts", async (t) => {
  const started = Promise.withResolvers(),
    closed = Promise.withResolvers();
  const { connection } = await fixture(t, (res, i) => {
    if (i <= 5)
      res.end(
        JSON.stringify({
          status: "completed",
          output: [{ type: "function_call", call_id: `call-${i}`, ...fn }],
          usage: { input_tokens: 6 },
        }),
      );
    else {
      res.once("close", () => closed.resolve());
      started.resolve();
    }
  });
  const controller = new AbortController();
  const receipts = [];
  const result = createProviderAdapter(connection, ref)(
    { ...request, tools: [tool] },
    controller.signal,
    async () => ({ status: "succeeded" }),
    (v) => receipts.push(v),
  );
  await Promise.race([started.promise, result]);
  controller.abort(new Error("cancel test"));
  await assert.rejects(result, /cancel test/);
  await closed.promise;
  assert.deepEqual(
    receipts.map(({ modelMs: _, ...rest }) => rest),
    Array.from({ length: 5 }, () => ({
      model: ref.model,
      usage: { inputTokens: 6 },
    })),
  );
});

test("API keys are bound to one data directory, connection, endpoint and billing scope", async () => {
  const records = new Map();
  const open = (id) => ({
    getPassword: () => records.get(id) ?? null,
    setPassword: (value) => records.set(id, value),
    deleteCredential: () => records.delete(id),
  });
  const api = {
    ...connection,
    authMethod: "api_key",
    baseUrl: "https://example.test/v1",
    projectId: "project",
  };
  const store = sessionStore(api, open);
  assert.equal(store.models, undefined);
  assert.deepEqual(store.session(), { status: "required" });
  await store.login(true, Readable.from(["dummy_fixture_key\n"]));
  assert.deepEqual(store.session(), { status: "authorized" });
  assert.equal(await store.token(), "dummy_fixture_key");
  for (const patch of [
    { baseUrl: "https://changed.test/v1" },
    { projectId: "other" },
    { organizationId: "other" },
    { type: "other" },
    { instance: "other" },
    { dataDir: "/other" },
  ]) {
    const changed = sessionStore({ ...api, ...patch }, open);
    assert.deepEqual(changed.session(), { status: "required" });
    await assert.rejects(changed.token(), /Authorize this connection/);
  }
  await assert.rejects(
    store.login(true, Readable.from(["first\nsecond"])),
    /one nonempty API key/,
  );
  await store.logout();
  assert.equal(records.size, 0);
  assert.throws(
    () => checkTarget({ ...api, baseUrl: "http://example.test/v1" }),
    /HTTPS/,
  );
  assert.throws(
    () => checkTarget({ ...api, authMethod: "chatgpt_oauth" }),
    /subscription target/,
  );
  await assert.rejects(
    authorizeProvider(connection, "login"),
    /This connection needs no authorization/,
  );
  await assert.rejects(accountModels(connection), /catalog source/);
});

test("Zen keys only sync eligible chat models from the fixed account endpoint", async (t) => {
  const zen = connectionFor("/fixture", "opencode_zen_api_key", "team", {});
  assert.equal(zen.baseUrl, "https://opencode.ai/inference/openai/v1");
  assert.equal(zen.protocol, "chat_completions");
  assert.throws(
    () => checkTarget({ ...zen, baseUrl: "https://example.test" }, "account"),
    /catalog source/,
  );
  let saved;
  const store = sessionStore(zen, () => ({
    getPassword: () => saved,
    setPassword: (value) => {
      saved = value;
    },
    deleteCredential: () => {
      saved = undefined;
    },
  }));
  await store.login(true, Readable.from(["fixture-one"]));
  const first = store.session();
  assert.match(first.accountKey, /^[a-f0-9]{64}$/);
  await store.login(true, Readable.from(["fixture-two"]));
  assert.notEqual(store.session().accountKey, first.accountKey);
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://opencode.ai/inference/v1/models");
    assert.equal(init.headers.get("Authorization"), "Bearer fixture-two");
    assert.equal(init.redirect, "error");
    return Response.json({
      data: [
        { type: "image", id: "image" },
        {
          type: "chat",
          id: "free",
          cost: { text: { input: { price: 0 }, output: { price: 0 } } },
        },
        {
          type: "chat",
          id: "text",
          name: "Text",
          capabilities: {
            structured_output: true,
            tools: { supported: false },
            reasoning: { supported: true, effort: ["low", "high", "high"] },
          },
          api: { responses: { base_url: "https://example.test" } },
        },
        { type: "chat", id: "unknown" },
      ],
    });
  });
  assert.deepEqual(await store.models(await store.token()), [
    {
      id: "text",
      name: "Text",
      capabilities: { json: true, tools: false, reasoning: true },
      parameters: { reasoningEffort: { choices: ["low", "high"] } },
    },
    { id: "unknown" },
  ]);
  await store.logout();
  assert.deepEqual(store.session(), { status: "required" });
});

test("Subscription rules bind the official target to Responses and an account catalog", () => {
  const subscription = {
    ...connection,
    authMethod: "chatgpt_oauth",
    baseUrl: resource,
  };
  checkTarget(subscription, "account");
  for (const patch of [
    { protocol: "chat_completions" },
    { baseUrl: "https://example.test/v1" },
    { organizationId: "org_test" },
    { projectId: "project_test" },
  ]) {
    assert.throws(
      () => checkTarget({ ...subscription, ...patch }, "account"),
      /subscription target/,
    );
  }
  assert.throws(() => checkTarget(connection, "account"), /catalog source/);
  assert.throws(() => checkTarget(subscription, "shared"), /catalog source/);
});

test("Existing protected registrations keep a stable account key across token rotation, isolated by client and subject", () => {
  const subscription = {
    ...connection,
    authMethod: "chatgpt_oauth",
    baseUrl: resource,
  };
  const registration = {
    subject: "first_subject",
    clientId: "first_client",
    session: {
      access: "fixture_access",
      refresh: "fixture_refresh",
      expires: Date.now() + 3600000,
      scopes: ["chatgpt.tokens.use.direct"],
    },
  };
  const binding = createHash("sha256")
    .update(JSON.stringify(["chatgpt_oauth", resource, null, null]))
    .digest("hex");
  const open = () => ({
    getPassword: () =>
      JSON.stringify({
        binding,
        credential: { kind: "chatgpt_oauth", registration },
      }),
    setPassword: assert.fail,
    deleteCredential: assert.fail,
  });
  const read = () => sessionStore(subscription, open).session();
  const original = read();
  assert.equal(original.status, "authorized");
  assert.match(original.accountKey, /^[a-f0-9]{64}$/);
  registration.session.access = "rotated";
  registration.session.refresh = "renewed";
  assert.deepEqual(read(), original);
  registration.subject = "other_subject";
  assert.notEqual(read().accountKey, original.accountKey);
  registration.subject = "first_subject";
  registration.clientId = "other_client";
  assert.notEqual(read().accountKey, original.accountKey);
  delete registration.session;
  assert.deepEqual(read(), { status: "required" });
});

test("ChatGPT sign-in checks state, PKCE, issuer, signature, identity, scopes and refresh rotation using a simulated issuer", async (t) => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  const host = `urn:uuid:${randomUUID()}`;
  const actualFetch = globalThis.fetch;
  let auth,
    revocations = 0,
    subject = "account",
    scope = "chatgpt.tokens.use.direct";
  const callback = async (url) => {
    auth = url.searchParams;
    assert.equal(url.origin, "https://auth.openai.com");
    assert.equal(auth.get("ext_agent_host_id"), host);
    const target = new URL(auth.get("redirect_uri"));
    assert.equal(target.hostname, "127.0.0.1");
    target.search = new URLSearchParams({
      state: "wrong",
      code: "test",
      client_id: "oaiapp_test",
    });
    assert.equal((await actualFetch(target)).status, 400);
    target.searchParams.set("state", auth.get("state"));
    await actualFetch(target);
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === "https://auth.openai.com/.well-known/jwks.json")
      return Response.json({ keys: [{ ...jwk, alg: "RS256", kid: "local" }] });
    const params = options.body;
    assert.equal(params.get("client_id"), "oaiapp_test");
    if (url === "https://auth.openai.com/api/accounts/oauth/revoke") {
      revocations++;
      assert.equal(params.get("token"), "new_refresh");
      return new Response();
    }
    assert.equal(url, "https://auth.openai.com/api/accounts/oauth/token");
    assert.equal(params.get("resource"), resource);
    if (params.get("grant_type") === "refresh_token") {
      assert.equal(params.get("refresh_token"), "first_refresh");
      return Response.json({
        access_token: "new_access",
        refresh_token: "new_refresh",
        token_type: "Bearer",
        expires_in: 3600,
      });
    }
    assert.equal(params.get("redirect_uri"), auth.get("redirect_uri"));
    assert.equal(
      createHash("sha256")
        .update(params.get("code_verifier"))
        .digest("base64url"),
      auth.get("code_challenge"),
    );
    const jwt = await new SignJWT({ nonce: auth.get("nonce") })
      .setProtectedHeader({ alg: "RS256", kid: "local" })
      .setIssuer("https://auth.openai.com")
      .setAudience("oaiapp_test")
      .setSubject(subject)
      .setExpirationTime("5m")
      .sign(privateKey);
    return Response.json({
      access_token: "first_access",
      refresh_token: "first_refresh",
      scope,
      token_type: "Bearer",
      expires_in: 3600,
      id_token: jwt,
    });
  });
  let registration;
  const store = subscriptionSession(
    {
      host: () => ({ getPassword: () => host }),
      read: () => structuredClone(registration),
      save(value) {
        registration = structuredClone(value);
      },
    },
    callback,
  );
  assert.deepEqual(store.session(), { status: "required" });
  await store.login();
  assert.equal(auth.get("client_id"), "dynamic_agent_client");
  assert.equal(registration.subject, "account");
  const first = store.session();
  assert.equal(first.status, "authorized");
  assert.match(first.accountKey, /^[a-f0-9]{64}$/);
  assert.deepEqual(Object.keys(first).sort(), ["accountKey", "status"]);
  registration.session.expires = Date.now() - 1;
  assert.equal(await store.token(), "new_access");
  assert.equal(registration.session.access, "new_access");
  assert.deepEqual(store.session(), first);
  await store.logout();
  assert.equal(revocations, 1);
  assert.deepEqual(store.session(), { status: "required" });
  assert.deepEqual(registration, {
    clientId: "oaiapp_test",
    subject: "account",
  });
  await assert.rejects(store.token(), /Authorize this connection/);
  await store.login();
  const second = store.session();
  assert.equal(second.status, "authorized");
  assert.notEqual(second.accountKey, first.accountKey);
  subject = "second";
  await assert.rejects(store.login(), /identity did not match/);
  assert.deepEqual(store.session(), second);
  assert.equal(auth.get("client_id"), "oaiapp_test");
  assert.equal(auth.has("agent_name_hint"), false);
  scope = "openid email";
  await assert.rejects(
    signIn(host, undefined, callback),
    /permission was not granted/,
  );
});

test("MiniMax China and Zen route model requests through their preset protocols", async (t) => {
  const endpoints = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const body = JSON.parse(options.body);
    const chat = !!body.messages;
    endpoints.push([url, body.model]);
    assert.equal(options.headers.get("authorization"), "Bearer fixture_key");
    assert.equal(chat ? body.reasoning_effort : body.reasoning.effort, "low");
    assert.equal(
      (chat ? body.tools[0].function : body.tools[0]).name,
      tool.name,
    );
    return Response.json(
      chat
        ? { choices: [{ message: { content: "4" }, finish_reason: "stop" }] }
        : { output: [message("4")] },
    );
  });
  for (const [type, model] of [
    ["minimax_china_api_key", "MiniMax-M3.1-Flash"],
    ["opencode_zen_api_key", "gpt-5.4"],
  ]) {
    const result = await generate(
      connectionFor("/fixture", type, "test", {}),
      { type, model, instance: "test", options: { reasoningEffort: "low" } },
      { ...request, tools: [tool] },
      "fixture_key",
      assert.fail,
      () => {},
    );
    assert.equal(result.text, "4");
  }
  assert.deepEqual(endpoints, [
    ["https://api.minimax.cn/v1/responses", "MiniMax-M3.1-Flash"],
    ["https://opencode.ai/inference/openai/v1/chat/completions", "gpt-5.4"],
  ]);
});

test("OpenAI API keys use the selected billing scope without subscription streaming or tool namespaces", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, `${resource}/responses`);
    assert.equal(options.headers.get("authorization"), "Bearer fixture_key");
    assert.equal(options.headers.get("openai-organization"), "org_test");
    assert.equal(options.headers.get("openai-project"), "project_test");
    const body = JSON.parse(options.body);
    assert.equal(body.stream, undefined);
    assert.equal(body.tools[0].type, "function");
    return Response.json({ output: [message("4")] });
  });
  const result = await generate(
    {
      ...connection,
      baseUrl: resource,
      authMethod: "api_key",
      organizationId: "org_test",
      projectId: "project_test",
    },
    ref,
    { ...request, tools: [tool] },
    "fixture_key",
    assert.fail,
    () => {},
  );
  assert.equal(result.text, "4");
});

test("subscription models keep the account's own effort choices and active context window", async (t) => {
  const row = (slug, fields) => ({ slug, visibility: "list", ...fields });
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      models: [
        row("custom", {
          display_name: "User model",
          context_window: 500000,
          max_context_window: 872000,
          supported_reasoning_levels: [
            { effort: "low", description: "Quick" },
            { effort: "ultra" },
            { effort: "low" },
            { effort: "persistent" },
          ],
          default_reasoning_level: "ultra",
          multi_agent_reasoning_effort: "high",
          supports_reasoning_effort_updates: false,
          supports_parallel_tool_calls: true,
          base_instructions: "do not copy",
        }),
        row("fixed", {
          supported_reasoning_levels: [],
          default_reasoning_level: "high",
        }),
        row("mismatch", {
          supported_reasoning_levels: [{ effort: "medium" }],
          default_reasoning_level: "low",
        }),
        row("unknown", {
          default_reasoning_level: "high",
          max_context_window: 872000,
        }),
        row("malformed", {
          display_name: null,
          supported_reasoning_levels: [{ effort: "unsafe value" }],
          context_window: -1,
        }),
      ],
    }),
  );
  assert.deepEqual(await listAccountModels("dummy_token"), [
    {
      id: "custom",
      name: "User model",
      capabilities: { reasoning: true },
      limits: { contextWindowTokens: 500000 },
      parameters: {
        reasoningEffort: {
          choices: ["low", "ultra", "persistent"],
          default: "ultra",
        },
      },
    },
    { id: "fixed", parameters: { reasoningEffort: { choices: [] } } },
    {
      id: "mismatch",
      capabilities: { reasoning: true },
      parameters: { reasoningEffort: { choices: ["medium"] } },
    },
    { id: "unknown" },
    { id: "malformed" },
  ]);
});

test("Subscription account picker preserves order, streams require a completed event and namespace tools", async (t) => {
  const subscription = {
    ...connection,
    authMethod: "chatgpt_oauth",
    baseUrl: resource,
  };
  const { models: listAccountModels } = sessionStore(subscription, () => ({
    getPassword: assert.fail,
    setPassword: assert.fail,
    deleteCredential: assert.fail,
  }));
  let mode = "list";
  let effort;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.get("authorization"), "Bearer dummy_token");
    if (mode === "invalid") {
      return Response.json({
        models: [{ slug: "constructor", visibility: "list" }],
      });
    }
    if (mode === "list") {
      assert.equal(url, `${resource}/models`);
      return Response.json({
        models: [
          {
            slug: "z",
            display_name: "Model Z",
            visibility: "list",
            internal: "omit",
          },
          { slug: "b", visibility: "hide" },
          { slug: "a", visibility: "list" },
        ],
      });
    }
    assert.equal(url, `${resource}/responses`);
    const body = JSON.parse(options.body);
    assert.equal(body.stream, true);
    assert.equal(body.store, false);
    assert.deepEqual(body.reasoning, effort ? { effort } : undefined);
    assert.equal(body.tools[0].type, "namespace");
    assert.equal(body.tools[0].name, "loom");
    const event =
      mode === "done" || mode === "wrong_namespace"
        ? {
            type: "response.completed",
            response: {
              model: "test",
              status: "completed",
              reasoning: { effort: "medium" },
              usage: { output_tokens_details: { reasoning_tokens: 0 } },
              output:
                mode === "done"
                  ? [message("5")]
                  : [
                      {
                        type: "function_call",
                        call_id: "call",
                        namespace: "other",
                        ...fn,
                      },
                    ],
            },
          }
        : { type: mode };
    return new Response(`data: ${JSON.stringify(event)}\n\n`, {
      headers: { "content-type": "text/event-stream" },
    });
  });
  assert.deepEqual(await listAccountModels("dummy_token"), [
    { id: "z", name: "Model Z" },
    { id: "a" },
  ]);
  mode = "invalid";
  await assert.rejects(
    listAccountModels("dummy_token"),
    /invalid account model list/,
  );
  const call = () =>
    generate(
      subscription,
      effort ? { ...ref, options: { reasoningEffort: effort } } : ref,
      { ...request, tools: [tool] },
      "dummy_token",
      assert.fail,
      () => {},
    );
  mode = "done";
  assert.deepEqual(await call(), {
    text: "5",
    facts: {
      model: "test",
      reportedEffort: "medium",
      usage: { reasoningTokens: 0 },
    },
  });
  for (effort of ["low", "high", "ultra"])
    assert.equal((await call()).text, "5");
  effort = undefined;
  mode = "wrong_namespace";
  await assert.rejects(call(), /Unknown tool namespace/);
  mode = "response.output_text.delta";
  await assert.rejects(call(), /before response.completed/);
  mode = "response.failed";
  await assert.rejects(call(), /did not complete/);
});
