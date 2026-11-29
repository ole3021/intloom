import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("Hello uses its development CLI for authoring and retains the SDK for declaration consumers", () => {
  const hello = JSON.parse(
    readFileSync(
      new URL("../../examples/hello-loom/package.json", import.meta.url),
      "utf8",
    ),
  );
  const cli = JSON.parse(
    readFileSync(
      new URL("../../apps/cli/package.json", import.meta.url),
      "utf8",
    ),
  );

  assert.equal(hello.scripts.typecheck, "intloom check");
  assert.equal(hello.scripts.build, "intloom build");
  assert.ok(hello.devDependencies["@intloom/cli"]);
  assert.ok(cli.bin.intloom);
  assert.ok(cli.dependencies["@intloom/compiler"]);
  assert.equal(hello.devDependencies["@intloom/compiler"], undefined);
  assert.equal(hello.dependencies["@intloom/compiler"], undefined);
  assert.equal(hello.dependencies["@intloom/cli"], undefined);
  assert.ok(hello.dependencies["@intloom/loom-sdk"]);
  assert.equal(hello.devDependencies["@intloom/loom-sdk"], undefined);
  assert.ok(hello.dependencies.zod);
});
