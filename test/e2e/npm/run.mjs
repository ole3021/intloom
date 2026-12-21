// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: Runs under Node in a workspace or an archive-only consumer job.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { packFrameworkArchives } from "../../../scripts/npm-archives.mjs";

const reuse = process.env.INTLOOM_REQUIRE_ARCHIVES === "1";
const target = process.env.INTLOOM_ARCHIVES_DIR;
if (reuse) assert.ok(target, "Provide the verified archives directory");
const scratch = mkdtempSync(join(tmpdir(), "intloom-npm-"));
try {
  const archives = target ? resolve(target) : join(scratch, "archives");
  if (!reuse) packFrameworkArchives(archives, scratch);
  // Each suite runs independent npm installs, daemons and interactive clients.
  execFileSync(
    process.execPath,
    ["--test", "--test-concurrency=2", "test/e2e/npm/*.test.mjs"],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        INTLOOM_FRAMEWORK_ARCHIVES: archives,
      },
    },
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
