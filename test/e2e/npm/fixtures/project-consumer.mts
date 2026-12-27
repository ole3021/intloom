import type { KernelServer } from "@intloom/kernel/diagnostics";
import type project from "@intloom-fixture/project-loom";
import type { ProjectInput } from "@intloom-fixture/project-loom";
// @ts-expect-error The adapter ships in the archive, but has no npm subpath.
export type { ProjectInput as PrivateInput } from "@intloom-fixture/project-loom/src/adapt.js";
import type { LoomListEntry, NamedLoomBinding } from "@intloom/kernel";
import type { ExecInput } from "@intloom/loom-sdk/framework";
import {
  askFor,
  setFor,
  webFor,
  reusable,
} from "@intloom-fixture/project-loom";
import { save, read, query, approve } from "@intloom-fixture/notes";
import { z } from "@intloom/loom-sdk/zod";
import {
  code,
  type CodeContext,
  type WebReadResult,
  type StorageSet,
  type InputHints,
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
const note: ExecInput<typeof save.component> = "New note";
// @ts-expect-error The adapter converts the public object to a string.
const invalid: ExecInput<typeof save.component> = { note: "New note" };
const stored = await context.storage.get("latest", { scope: "loom" });
if (stored !== undefined) await context.storage.set("draft", stored);
void [kinds, entryId, note, invalid];
declare const draft: Draft;
const store: StorageSet = setFor(context);
await store("draft", { draft, items: [draft] });
// @ts-expect-error Convert dates to a JSON representation before storing.
await store("invalid", { date: new Date() });
const web = webFor(context);
const hits = await web.search({ query: "museum", domains: ["example.org"] });
if (hits.status === "ok") {
  for (const { url } of hits.results) {
    const page: WebReadResult = await web.read({ url });
    if (page.status === "ok") await store("source", page);
  }
}
const ask = askFor(context);
const question = { mode: "text", question: "Ready?" } as const;
const reply = await ask({ ...question, schema: z.literal("yes") });
const answer: "yes" = reply.value;
void answer;
// @ts-expect-error A text question cannot supply a number to the transform.
await ask({ ...question, schema: z.number().transform(String) });
const hint = {
  fields: { prompt: { control: "multiline" } },
} satisfies InputHints;
void hint;
reusable
  .step("count", code({ fn: (count: number) => count }), {
    input: (files) => files.length,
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
  const { loom }: { loom: NamedLoomBinding } = await runtime.resolveLoom({
    projectDir,
    name: eligible.packageName,
  });
  const input = { prompt: "Archive fixture" } satisfies ProjectInput;
  const converted: ExecInput<typeof project> = input.prompt;
  void converted;
  const { runId } = await runtime.startRun({ loom, input });
  return (await runtime.getRun(runId))?.loom;
}
