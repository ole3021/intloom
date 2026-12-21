import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

test("the first search waits for all index writes, including the last document", async (t) => {
  // Rspress normally gets the index URL from Rspack's virtual module.
  let flexsearch;
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name === "virtual-page-data")
        return {
          shortCircuit: true,
          url: "data:text/javascript,export const searchIndexHash = {}",
        };
      const result = next(name, context);
      if (name === "flexsearch") flexsearch = result.url;
      return result;
    },
  });
  t.after(() => hooks.deregister());
  const { LocalProvider } = await import(
    "@rspress/core/dist/theme/components/Search/logic/providers/LocalProvider.js"
  );
  const { Document } = await import(flexsearch);
  const provider = new LocalProvider();
  const title = "输入昵称，启动任务";
  const routePath = "/zh/docs/guide/quick-start";
  t.mock.method(provider, "fetchSearchIndex", async () => [
    { title: "Intloom", routePath: "/zh/", content: "", toc: [] },
    { title, routePath, content: title, toc: [] },
  ]);
  const gate = Promise.withResolvers();
  const add = Document.prototype.addAsync;
  t.mock.method(Document.prototype, "addAsync", async function (id, page) {
    if (id === routePath) await gate.promise;
    return add.call(this, id, page);
  });

  let ready = false;
  const init = provider.init({}).then(() => {
    ready = true;
  });
  await setImmediate();
  const premature = ready;
  gate.resolve();
  await init;
  assert.equal(premature, false, "index reported ready with pending writes");
  const [group] = await provider.search({ keyword: title, limit: 7 });
  assert.ok(group.hits.some((hit) => hit.routePath === routePath));
});
