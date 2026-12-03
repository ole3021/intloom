import type project from "@intloom-fixture/project-loom";
import type { ProjectInput } from "@intloom-fixture/project-loom";
// @ts-expect-error The adapter ships in the archive, but has no npm subpath.
export type { ProjectInput as PrivateInput } from "@intloom-fixture/project-loom/src/adapt.js";
import type {
  KernelServer,
  LoomListEntry,
  NpmLoomBinding,
} from "@intloom/kernel";
import type { ExecInput } from "@intloom/loom-sdk/framework";

export async function consumeProject(
  runtime: KernelServer,
  projectDir: string,
) {
  const candidates: readonly LoomListEntry[] = await runtime.listLooms({
    projectDir,
  });
  const eligible = candidates.find(
    (candidate) =>
      candidate.status === "available" && candidate.usage === "project",
  );
  if (!eligible) return;
  const { loom }: { loom: NpmLoomBinding } = await runtime.loadLoom({
    projectDir,
    name: eligible.packageName,
  });
  const input = { prompt: "Archive fixture" } satisfies ProjectInput;
  const converted: ExecInput<typeof project> = input.prompt;
  void converted;
  const { runId } = await runtime.startRun({ loom, input });
  return (await runtime.getRun(runId))?.loom;
}
