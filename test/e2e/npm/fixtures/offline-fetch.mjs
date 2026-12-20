// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: Only injected into standalone test processes.
import assert from "node:assert/strict";
import { appendFileSync, readFileSync } from "node:fs";
import { modelResponse } from "./offline-model.mjs";

const transport = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  if (new URL(request.url).hostname === "127.0.0.1")
    return transport(input, init);
  const scenario = process.env.INTLOOM_CLI_TEST_CASE;
  const fixture = scenario && JSON.parse(readFileSync(scenario, "utf8"));
  if (request.url === "https://wttr.in/?format=j1") {
    assert.equal(
      process.env.OPENAI_API_KEY,
      undefined,
      "Provider key leaked into Code",
    );
    if (fixture) appendFileSync(fixture.audit, '{"kind":"weather"}\n');
    if (fixture?.weatherFailure) return new Response(null, { status: 503 });
    return Response.json({
      nearest_area: [{ areaName: [{ value: "Offline City" }] }],
      current_condition: [{ temp_C: "20", weatherCode: "113" }],
    });
  }
  return modelResponse(request, (body) => {
    const calls = readFileSync(fixture.audit, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean).length;
    const next = fixture.responses[calls];
    assert.ok(next, "Unexpected model call");
    if (next.includes)
      assert.ok(JSON.stringify(body.input).includes(next.includes));
    if (next.tool)
      assert.ok(body.tools.some(({ name }) => name === next.tool.name));
    appendFileSync(fixture.audit, '{"kind":"model"}\n');
    return next;
  });
};
