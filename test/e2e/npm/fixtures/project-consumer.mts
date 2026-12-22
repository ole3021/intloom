import type { KernelServer } from "@intloom/kernel/diagnostics";
import type project from "@intloom-fixture/project-loom";
import type { ProjectInput } from "@intloom-fixture/project-loom";
// @ts-expect-error The adapter ships in the archive, but has no npm subpath.
export type { ProjectInput as PrivateInput } from "@intloom-fixture/project-loom/src/adapt.js";
import type { LoomListEntry, NpmLoomBinding } from "@intloom/kernel";
import type { ExecInput } from "@intloom/loom-sdk/framework";
import { askFor, setFor, reusable } from "@intloom-fixture/project-loom";
import { save, read, query, approve } from "@intloom-fixture/notes";
import { z } from "@intloom/loom-sdk/zod";
import {
  code,
  type CodeContext,
  type StorageSet,
  type InputDescription,
} from "@intloom/loom-sdk";

interface Draft {
  title: string;
}
declare const context: CodeContext;
const entryId: string = context.entryId;
const kinds: ["entry", "code", "agent", "workflow"] = [
  save.kind,
  read.kind,
  query.kind,
  approve.kind,
];
const note: ExecInput<typeof save.exec> = "New note";
// @ts-expect-error The adapter converts the public object to a string.
const invalid: ExecInput<typeof save.exec> = { note: "New note" };
const stored = await context.storage.get("latest", { scope: "loom" });
if (stored !== undefined) await context.storage.set("draft", stored);
void [kinds, entryId, note, invalid];
declare const draft: Draft;
const store: StorageSet = setFor(context);
await store("draft", { draft, items: [draft] });
// @ts-expect-error Convert dates to a JSON representation before storing.
await store("invalid", { date: new Date() });
const ask = askFor(context);
const question = { mode: "text", question: "Ready?" } as const;
const reply = await ask({ ...question, schema: z.literal("yes") });
const answer: "yes" = reply.value;
void answer;
// @ts-expect-error A text question cannot supply a number to the transform.
await ask({ ...question, schema: z.number().transform(String) });
const hint = {
  fields: { prompt: { control: "multiline" } },
} satisfies InputDescription;
void hint;
reusable
  .step("count", {
    exec: code({ fn: (count: number) => count }),
    input: { transform: ({ data }) => data.length },
  })
  .build();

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
