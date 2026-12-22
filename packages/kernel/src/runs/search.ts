import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import type { AskSubmission, JsonValue } from "@intloom/loom-sdk/framework";
import type { Question, RunHit, RunRecord } from "./contracts.ts";
import { runOutcome } from "./outcome.ts";

type Receipt = { historyId: number; answer?: AskSubmission };
type Row = Record<string, SQLOutputValue>;

function excerpt(text: string, fields: readonly (string | undefined)[]) {
  for (const field of fields) {
    if (field === undefined) continue;
    const index = field.toLowerCase().indexOf(text);
    if (index === -1) continue;
    const line = field.replace(/[\r\n\u2028\u2029]/gu, " ");
    const chars = Array.from(line);
    if (chars.length <= 160) return line;
    const start = Math.max(0, Array.from(line.slice(0, index)).length - 32);
    const end = start + (start ? 158 : 159);
    return (
      (start ? "…" : "") +
      chars.slice(start, end).join("") +
      (end < chars.length ? "…" : "")
    );
  }
}

function valueText(value: JsonValue) {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function questionHit(
  text: string,
  item: Question,
  receipt?: Receipt,
): RunHit | undefined {
  const { questionId, question, status } = item;
  const fields = [questionId, question.question];
  const answer = receipt?.answer;
  if (item.answer?.status === "answered")
    fields.push(valueText(item.answer.value));
  if (status === "answered" && answer?.status === "answered") {
    fields.push(valueText(answer.value));
    if ("options" in question) {
      const choices = Array.isArray(answer.value)
        ? answer.value
        : [answer.value];
      for (const choice of choices) {
        if (
          choice &&
          typeof choice === "object" &&
          "kind" in choice &&
          choice.kind === "option" &&
          "value" in choice
        ) {
          const option = question.options.find(
            (entry) => entry.value === choice.value,
          );
          if (option) fields.push(option.label);
        }
      }
    }
  }
  const hit = excerpt(text, fields);
  if (!hit) return;
  return status === "pending" || status === "deferred"
    ? { source: "question", questionId, excerpt: hit }
    : {
        source: "receipt",
        questionId,
        excerpt: hit,
        ...(receipt && { historyId: receipt.historyId }),
      };
}

function runHits(
  run: RunRecord,
  text: string,
  receipts: Map<string, Receipt>,
): RunHit[] {
  const hits: RunHit[] = [];
  for (const item of [...run.questions].sort(
    (left, right) =>
      left.createdAt.localeCompare(right.createdAt) ||
      left.questionId.localeCompare(right.questionId),
  )) {
    const hit = questionHit(text, item, receipts.get(item.questionId));
    if (hit) hits.push(hit);
  }
  if (hits.length)
    return hits.sort(
      (a, b) => Number(a.source === "receipt") - Number(b.source === "receipt"),
    );

  const outcome = runOutcome(run);
  const file = excerpt(
    text,
    (outcome?.files ?? run.files).map((item) => item.path),
  );
  if (file) return [{ source: "file", excerpt: file }];
  if (outcome) {
    for (const refs of [outcome.outputs.result, outcome.outputs.current]) {
      for (const [name, ref] of Object.entries(refs)) {
        const hit = excerpt(text, [
          name,
          ref.description,
          ...("paths" in ref ? ref.paths : [ref.path]),
        ]);
        if (hit) return [{ source: "file", excerpt: hit }];
      }
    }
    if (outcome.value !== undefined) {
      const hit = excerpt(text, [valueText(outcome.value)]);
      if (hit) return [{ source: "result", excerpt: hit }];
    }
  }
  const { loom } = run;
  const hit = excerpt(text, [
    run.runId,
    loom.name,
    loom.version,
    run.displayName,
    run.entryId,
    run.entryName,
    "projectDir" in loom ? loom.projectDir : undefined,
  ]);
  return hit ? [{ source: "run", excerpt: hit }] : [];
}

/** Finish each SQL batch before yielding so concurrent answers can commit. */
export function* matchingRuns(
  database: DatabaseSync,
  candidates: (after: number | undefined, size: number) => Row[],
  position: number | undefined,
  text: string,
  count: number,
): Generator<void, { row: Row; hits: RunHit[] }[]> {
  const read = database.prepare(`SELECT run_id, sequence, record FROM run_events
    WHERE run_id IN (SELECT value FROM json_each(?)) AND (
      (json_extract(record, '$.type') = 'answer' AND json_extract(record, '$.data.result.status') = 'accepted')
      OR (json_extract(record, '$.type') = 'question' AND json_extract(record, '$.data.status') = 'cancelled')
    ) ORDER BY sequence`);
  const matches: { row: Row; hits: RunHit[] }[] = [];
  const batchSize = 100;
  let after = position;
  while (true) {
    const batch = candidates(after, batchSize).map(({ record, ...row }) => ({
      row,
      run: JSON.parse(String(record)) as RunRecord,
    }));
    const ids = batch
      .filter(({ run }) =>
        run.questions.some(
          ({ status }) => status !== "pending" && status !== "deferred",
        ),
      )
      .map(({ run }) => run.runId);
    const receipts = new Map<string, Map<string, Receipt>>();
    if (ids.length) {
      for (const row of read.iterate(JSON.stringify(ids))) {
        const { data } = JSON.parse(String(row.record)) as {
          data: { questionId: string; answer?: AskSubmission };
        };
        const runId = String(row.run_id);
        const byQuestion = receipts.get(runId) ?? new Map<string, Receipt>();
        byQuestion.set(data.questionId, {
          historyId: Number(row.sequence),
          ...(data.answer && { answer: data.answer }),
        });
        receipts.set(runId, byQuestion);
      }
    }
    for (const { row, run } of batch) {
      const hits = runHits(run, text, receipts.get(run.runId) ?? new Map());
      if (hits.length) matches.push({ row, hits });
      if (matches.length === count) return matches;
    }
    if (batch.length < batchSize) return matches;
    after = batch.at(-1)?.row.position as number;
    yield;
  }
}
