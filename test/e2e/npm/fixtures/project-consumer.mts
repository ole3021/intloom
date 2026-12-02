import type project from "@intloom-fixture/project-loom";
import type {
  KernelServer,
  LoomListEntry,
  NpmLoomBinding,
} from "@intloom/kernel";
import type { ExecInput } from "@intloom/loom-sdk/framework";
import type { LoomInput } from "@intloom/loom-sdk";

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
  const input = { prompt: "Archive fixture" } satisfies LoomInput;
  const converted: ExecInput<typeof project> = input.prompt;
  void converted;
  const { runId } = await runtime.startRun({ loom, input });
  return (await runtime.getRun(runId))?.loom;
}
