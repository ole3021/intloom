import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const metadata = (project) =>
  JSON.parse(
    readFileSync(
      new URL(`../../${project}/package.json`, import.meta.url),
      "utf8",
    ),
  );

test("Loom examples use the CLI for development and ship the SDK for consumers", () => {
  const cli = metadata("apps/cli");
  assert.deepEqual(cli.bin, { intloom: "./dist/bin.js" });
  assert.deepEqual(metadata("apps/cli/launcher").bin, {
    intloom: "./dist/bin.js",
    int: "./dist/bin.js",
  });
  assert.ok(cli.dependencies["@intloom/compiler"]);
  assert.ok(cli.dependencies["@intloom/kernel"]);

  for (const name of [
    "hello-loom",
    "meeting-notes",
    "trip-planner",
    "trip-planner-simple",
  ]) {
    const { scripts, dependencies, devDependencies } = metadata(
      `examples/${name}`,
    );
    assert.equal(scripts.build, "intloom loom build", name);
    assert.ok(devDependencies["@intloom/cli"], name);
    assert.equal(devDependencies["@intloom/loom-sdk"], undefined, name);
    assert.equal(devDependencies["@intloom/compiler"], undefined, name);
    for (const tool of ["cli", "compiler", "kernel"])
      assert.equal(dependencies[`@intloom/${tool}`], undefined, name);
    assert.ok(dependencies["@intloom/loom-sdk"], name);
    assert.equal(dependencies.zod, undefined, name);
  }
});
