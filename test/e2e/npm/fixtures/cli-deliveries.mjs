import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { delimiter, join } from "node:path";

export async function verifyDeliveredFile({
  cli,
  dataDir,
  directory,
  env,
  outcome,
}) {
  const { runId } = outcome;
  const [{ path }] = outcome.files;
  const bin = join(directory, "desktop-session");
  mkdirSync(bin);
  const log = join(bin, "opened.jsonl");
  writeFileSync(
    join(bin, process.platform === "darwin" ? "open" : "xdg-open"),
    `#!/usr/bin/env node
require("node:fs").appendFileSync(${JSON.stringify(log)},JSON.stringify(process.argv.slice(2))+"\\n");`,
    { mode: 0o755 },
  );
  async function view(onPrompt) {
    const [command, ...args] =
      process.platform === "darwin"
        ? [
            "python3",
            "-c",
            // Apple's Python 3.9 keeps waiting on stdin after the PTY reaches EOF.
            `import os, pty, sys
def read_terminal(fd):
    chunk = os.read(fd, 4096)
    if not chunk:
        raise OSError("terminal closed")
    return chunk
sys.exit(os.waitstatus_to_exitcode(pty.spawn(sys.argv[1:], read_terminal)))`,
            cli,
            runId,
            "--data-dir",
            dataDir,
          ]
        : [
            "script",
            "-qec",
            'exec "$INTLOOM_TEST_BIN" "$INTLOOM_TEST_RUN" --data-dir "$INTLOOM_TEST_DATA"',
            "/dev/null",
          ];
    const child = spawn(command, args, {
      env: {
        ...env,
        PATH: `${bin}${delimiter}${env.PATH}`,
        INTLOOM_TEST_BIN: cli,
        INTLOOM_TEST_RUN: runId,
        INTLOOM_TEST_DATA: dataDir,
      },
      stdio: ["pipe", "pipe", "pipe"],
      signal: AbortSignal.timeout(30_000),
    });
    let output = "";
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    let prompted = false;
    const [[status]] = await Promise.all([
      once(child, "close"),
      (async () => {
        for await (const chunk of child.stdout.setEncoding("utf8")) {
          output += chunk;
          if (!prompted && output.includes("Open a delivered file by number")) {
            prompted = true;
            child.stdin.write(onPrompt?.() ?? "\n");
          }
        }
      })(),
    ]);
    assert.equal(status, 0, output);
    assert.equal(prompted, Boolean(onPrompt), output);
    return output;
  }
  await view(() => "\n");
  assert.equal(existsSync(log), false);
  assert.match(await view(() => "1\n\n"), /Sent to the system opener:/);
  assert.deepEqual(JSON.parse(readFileSync(log, "utf8")), [path]);

  const moved = join(bin, "moved.md");
  const refused = await view(() => {
    renameSync(path, moved);
    symlinkSync(moved, path);
    return "1\n\n";
  });
  try {
    assert.match(refused, /Cannot open .*outside-work-dir/);
    unlinkSync(path);
    assert.match(await view(), /File unavailable:/);
    assert.equal(readFileSync(log, "utf8").trim().split("\n").length, 1);
  } finally {
    if (existsSync(path)) unlinkSync(path);
    renameSync(moved, path);
  }
}
