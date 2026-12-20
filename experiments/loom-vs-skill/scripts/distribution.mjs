import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  realpath,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const root = fileURLToPath(new URL("../", import.meta.url));
const repo = resolve(root, "../..");
const output = root + "results/distribution";
await mkdir(output, { recursive: true });
const commands = [];
function run(command, args, cwd) {
  const r = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: process.env.HOME },
    timeout: 60000,
  });
  commands.push({
    command,
    args,
    cwd,
    exitCode: r.status,
    stdout: r.stdout,
    stderr: r.stderr,
  });
  if (r.status !== 0) throw Error("distribution command failed");
  return r.stdout;
}
let consumer;
try {
  const inputs = [
    repo + "/packages/loom-sdk",
    await realpath(root + "node_modules/zod"),
    root + "cases/long-running-agents/loom/dist",
    root + "cases/planner-generator-evaluator/loom/dist",
  ];
  const archives = [];
  for (const input of inputs) {
    const result = JSON.parse(
      run(
        "npm",
        [
          "pack",
          input,
          "--ignore-scripts",
          "--json",
          "--pack-destination",
          output,
        ],
        root,
      ),
    );
    archives.push(output + "/" + result[0].filename);
  }
  consumer = await mkdtemp(join(tmpdir(), "loom-consumer-"));
  await writeFile(
    consumer + "/package.json",
    '{"type":"module","private":true}',
  );
  run(
    "npm",
    [
      "install",
      "--offline",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      ...archives,
    ],
    consumer,
  );
  const evidence = JSON.parse(
    run(
      "node",
      [
        "--input-type=module",
        "-e",
        `import {readDefinition} from '@intloom/loom-sdk/framework';import a from '@loom-experiment/long-running-agents';import b from '@loom-experiment/planner-generator-evaluator';console.log(JSON.stringify([a,b].map(x=>({kind:x.kind,steps:x.steps.length,read:readDefinition({default:x},'default').ok}))));`,
      ],
      consumer,
    ),
  );
  await writeFile(
    output + "/verification.json",
    JSON.stringify(
      {
        passed: evidence.every((x) => x.read),
        evidence,
        archives: archives.map((x) => x.replace(root, "")),
        scope:
          "fresh offline npm archive consumer; definition load only, not business execution",
        commands,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(JSON.stringify(evidence));
} catch (error) {
  await writeFile(
    output + "/verification.json",
    JSON.stringify({ passed: false, error: error.message, commands }, null, 2) +
      "\n",
  );
  process.exitCode = 1;
} finally {
  if (consumer) await rm(consumer, { recursive: true, force: true });
}
