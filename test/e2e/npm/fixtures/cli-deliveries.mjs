import assert from "node:assert/strict";
import { renameSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { join } from "node:path";

export function verifyDeliveredFile({ checked, directory, outcome }) {
  const { runId, files } = outcome;
  const [{ path }] = files;
  const locate = (status = 0) =>
    checked(["result", runId, "--locate", path], status).result;
  const available = { status: "available", path };
  assert.deepEqual(locate(), available);

  // A recorded delivery survives removal, but is not authority to follow a
  // replacement symlink outside the Run's work directory.
  const moved = join(directory, "moved.md");
  renameSync(path, moved);
  try {
    symlinkSync(moved, path);
    assert.deepEqual(locate(1), { status: "outside-work-dir" });
    unlinkSync(path);
    assert.deepEqual(locate(1), { status: "unavailable" });
    assert.deepEqual(checked(["result", runId]).result.outcome, outcome);
    assert.deepEqual(
      checked(["result", runId, "--files"]).result.outcome.files,
      files,
    );
  } finally {
    rmSync(path, { force: true });
    renameSync(moved, path);
  }
  assert.deepEqual(locate(), available);
}
