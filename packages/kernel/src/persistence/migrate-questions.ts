import type { DatabaseSync } from "node:sqlite";

// Only transform Kernel envelopes. Question drafts, answers and business values are opaque.
interface Stored {
  [key: string]: unknown;
  interactions?: Stored[];
  data?: Stored;
  result?: Stored;
  interaction?: Stored;
  set?: Stored;
}
function renameQuestion({ id, ...question }: Stored) {
  return { ...question, questionId: id };
}
function splitQuestions(record: Stored, keepAuthorizations = true) {
  if (!record.interactions) return;
  record.questions = record.interactions
    .filter((item) => item.kind === "question")
    .map(renameQuestion);
  const authorizations = record.interactions.filter(
    (item) => item.kind === "authorization",
  );
  if (keepAuthorizations && authorizations.length)
    record.authorizations = authorizations;
  delete record.interactions;
}
export function migrateQuestions(db: DatabaseSync) {
  db.function("upgrade_questions", (kind, json) => {
    const record = JSON.parse(String(json)) as Stored;
    if (kind === "run") splitQuestions(record);
    if (kind === "change" && record.set) splitQuestions(record.set, false);
    const data = record.data;
    if (kind === "event" && data) {
      if (record.type === "created") splitQuestions(data);
      if (record.type === "interaction") {
        record.type = data.kind;
        if (data.kind === "question") record.data = renameQuestion(data);
      } else if (record.type === "answer" && "id" in data) {
        if (typeof data.answer === "string")
          record.type = "authorization-answer";
        else {
          record.data = renameQuestion(data);
          if (data.result?.interaction) {
            data.result.question = renameQuestion(data.result.interaction);
            delete data.result.interaction;
          }
        }
      }
    }
    return JSON.stringify(record);
  });
  db.exec(`
    UPDATE runs SET record=upgrade_questions('run',record) WHERE json_type(record,'$.interactions') IS NOT NULL;
    UPDATE run_journal_baselines SET record=upgrade_questions('run',record) WHERE json_type(record,'$.interactions') IS NOT NULL;
    UPDATE run_events SET record=upgrade_questions('event',record) WHERE json_extract(record,'$.type') IN ('created','interaction','answer');
    UPDATE run_state_updates SET change=upgrade_questions('change',change) WHERE json_type(change,'$.set.interactions') IS NOT NULL;
  `);
}
