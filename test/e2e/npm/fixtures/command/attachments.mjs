import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { built, jsonFile } from "./consumer.mjs";

export function verifyAttachments(t, installation) {
  const { call, submit, outcome } = installation.instance(t, "attachments");
  jsonFile(join(installation.runtime, "nickname.json"), { nickname: "Ada" });
  const attachments = built(
    installation.author,
    "strict-attachments",
    "code",
    `
    import {z} from "zod";
    export const inputSchema=z.strictObject({label:z.string()});
    export default {kind:"code",async fn(input,c){
      await c.fs.write({path:"receipt.txt",content:input.label,overwrite:true,deliver:true});
      if(input.label==="fail after save") throw new Error("After write");
      return input;
    }};`,
    {
      inputSchema: { module: "main.js", export: "inputSchema" },
      output: { receipt: { type: "file", path: "receipt.txt" } },
    },
  );
  const business = { label: "unchanged" };
  jsonFile(join(installation.runtime, "business.json"), business);
  for (const dir of ["one", "two"]) mkdirSync(join(installation.runtime, dir));
  const attached = submit(
    attachments,
    "--input-file",
    "business.json",
    "--attach-file",
    "nickname.json",
    "--attach-dir",
    "one",
    "--attach-file",
    "business.json",
    "--attach-dir",
    "two",
    "--work-dir",
    ".",
  );
  const delivered = outcome(attached);
  assert.deepEqual(delivered.value, business);
  assert.equal(delivered.outputs.status, "ready");
  assert.equal(
    readFileSync(delivered.outputs.result.receipt.path, "utf8"),
    "unchanged",
  );
  const [created] = call(["history", attached]).result.entries;
  const creation = call([
    "history",
    attached,
    "--entry",
    String(created.historyId),
  ]).result.entry;
  assert.deepEqual(creation.data.input, business);
  assert.deepEqual(creation.data.inputResources, {
    files: ["nickname.json", "business.json"].map((name) =>
      join(installation.runtime, name),
    ),
    folders: ["one", "two"].map((name) => join(installation.runtime, name)),
  });
  const badInput = submit(
    attachments,
    "--input",
    JSON.stringify({
      ...business,
      files: [join(installation.runtime, "nickname.json")],
    }),
  );
  assert.equal(outcome(badInput, 1).error.type, "validation");
  assert.deepEqual(
    call(["state", badInput]).result.snapshot.state.executions,
    [],
  );
  const afterWrite = submit(
    attachments,
    "--input",
    '{"label":"fail after save"}',
    "--work-dir",
    ".",
  );
  const failed = outcome(afterWrite, 1);
  assert.equal(failed.status.reason, "failed");
  assert.equal(readFileSync(failed.files[0].path, "utf8"), "fail after save");
  const scalar = built(
    installation.author,
    "typed-json",
    "code",
    `
    import {z} from "zod";
    export const inputSchema=z.custom(()=>true);
    export default {kind:"code",fn:value=>value};`,
    { inputSchema: { module: "main.js", export: "inputSchema" } },
  );
  assert.deepEqual(call(["loom", "info", scalar]).result.input, {
    kind: "custom",
  });
  for (const value of [42, false, "a string", [1, null], null]) {
    const id = submit(scalar, "--input", JSON.stringify(value));
    assert.deepEqual(outcome(id).value, value);
  }
}
