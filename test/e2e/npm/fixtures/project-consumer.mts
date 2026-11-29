import type project from "@intloom-fixture/project-loom";
import type {
  KernelRuntime,
  LoomListEntry,
  NpmLoomBinding,
} from "@intloom/kernel";
import type { ExecInput } from "@intloom/loom-sdk";

export async function consumeProject(
  runtime: KernelRuntime,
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
  const input = { prompt: "Archive fixture" } satisfies ExecInput<
    typeof project
  >;
  const { runId } = await runtime.startRun({ loom, input });
  return (await runtime.getRun(runId))?.loom;
}
