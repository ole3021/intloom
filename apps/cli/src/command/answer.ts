import { readFile } from "node:fs/promises";
import { addAbortSignal } from "node:stream";
import { buffer } from "node:stream/consumers";
import type { Question } from "@intloom/kernel";
import type { AskSubmission } from "@intloom/loom-sdk/framework";
import type { CommandContext } from "@stricli/core";
import { buildCommand } from "@stricli/core";
import { answerFor } from "../input.ts";
import { choiceAnswer } from "../operations/questions.ts";
import { clientFor } from "./client.ts";
import { CommandInputError } from "./errors.ts";
import { messages as m } from "./messages.ts";
import {
  argument,
  type Common,
  cli,
  common,
  flag,
  id,
  option,
} from "./options.ts";
import { canPrompt, loadPrompts } from "./prompts.ts";
import { type Format, perform, report, UsageError } from "./receipt.ts";
import { action } from "./terminal.ts";

type AnswerFlags = Common & {
  yes: boolean;
  no: boolean;
  text?: string;
  textFile?: string;
  choice?: string[];
  custom?: string[];
  skip: boolean;
  defer: boolean;
};

export async function promptAnswer(
  record: Question,
  ask: Awaited<ReturnType<typeof loadPrompts>>,
): Promise<AskSubmission> {
  const q = record.question;
  const message = [q.question, q.context].filter(Boolean).join("\n");
  const actions: { label: string; value: "skipped" | "deferred" }[] = [];
  if (q.allowSkip) actions.push({ label: m.skip, value: "skipped" });
  if (q.allowDefer) actions.push({ label: m.defer, value: "deferred" });

  if (q.mode === "text") {
    const hint = actions.length
      ? m.textHint({ actions: actions.map((a) => a.label).join(m.orSeparator) })
      : m.typeText;
    const reply = await ask.text(message, hint, (value) =>
      value || !actions.length ? answerFor(record, [value]) : undefined,
    );
    if (reply) return reply;
    const status = await ask.one<"skipped" | "deferred" | "answered">(m.blank, [
      ...actions,
      { label: m.submitBlank, value: "answered" },
    ]);
    return status === "answered" ? { status, value: "" } : { status };
  }
  if (q.mode === "confirm") {
    const value = await ask.one<boolean | "skipped" | "deferred">(message, [
      { label: m.yes, value: true },
      { label: m.no, value: false },
      ...actions,
    ]);
    return typeof value === "boolean"
      ? { status: "answered", value }
      : { status: value };
  }

  // Keep internal actions distinct from a Loom's own stable option values.
  type Choice =
    | { kind: "option"; value: string }
    | "custom"
    | "skipped"
    | "deferred";
  const options: { label: string; value: Choice }[] = q.options.map(
    ({ label, value }) => ({ label, value: { kind: "option", value } }),
  );
  if (q.allowCustom) options.push({ label: m.custom, value: "custom" });
  options.push(...actions);
  const picked =
    q.mode === "single"
      ? [await ask.one(message, options)]
      : await ask.many(
          message,
          options,
          (item) => item === "skipped" || item === "deferred",
        );
  const choices: string[] = [];
  const custom: string[] = [];
  for (const item of picked) {
    if (item === "skipped" || item === "deferred") return { status: item };
    if (item === "custom")
      custom.push(await ask.text(m.customOption, m.typeText, (value) => value));
    else choices.push(item.value);
  }
  return choiceAnswer(q, choices, custom);
}

async function submission(
  record: Question,
  flags: AnswerFlags,
  signal: AbortSignal,
  answer?: string,
  custom?: string,
): Promise<AskSubmission> {
  if (answer !== undefined)
    return answerFor(
      record,
      custom === undefined ? [answer] : [answer, custom],
    );
  if (flags.yes || flags.no)
    return answerFor(record, [flags.yes ? "/true" : "/false"]);
  if (flags.skip || flags.defer)
    return answerFor(record, [flags.skip ? "/skip" : "/defer"]);
  if (flags.choice?.length || flags.custom?.length)
    return choiceAnswer(
      record.question,
      flags.choice ?? [],
      flags.custom ?? [],
    );
  if (flags.textFile !== undefined || flags.text !== undefined) {
    if (record.question.mode !== "text")
      throw new CommandInputError((t) => t.textOnly);
    if (flags.textFile === undefined)
      return { status: "answered", value: flags.text ?? "" };
    const bytes =
      flags.textFile === "-"
        ? await buffer(addAbortSignal(signal, process.stdin))
        : await readFile(flags.textFile, { signal });
    try {
      return {
        status: "answered",
        value: new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      };
    } catch {
      throw new CommandInputError((t) => t.utf8Answer);
    }
  }
  return promptAnswer(record, await loadPrompts("answer", signal));
}

export const answer = buildCommand({
  docs: {
    brief: m.answer,
    customUsage: [
      "QUESTION_ID [ANSWER]",
      "QUESTION_ID --yes",
      "QUESTION_ID --text-file - --json",
      "QUESTION_ID --choice rail --choice walk",
    ],
    fullDescription: [
      m.answerOverview,
      m.answerRules,
      m.answerForms,
      m.answerSlash,
    ].join("\n"),
  },
  parameters: {
    flags: {
      ...common,
      yes: flag(m.yesFlag),
      no: flag(m.noFlag),
      text: option("TEXT", m.textFlag, (s) => s),
      textFile: option("FILE", m.textFile),
      choice: {
        ...option("VALUE", m.choiceFlag),
        variadic: true,
      },
      custom: {
        ...option("TEXT", m.customFlag),
        variadic: true,
      },
      skip: flag(m.skipFlag),
      defer: flag(m.deferFlag),
    },
    positional: {
      kind: "tuple",
      parameters: [
        argument("QUESTION_ID", m.questionId, id),
        {
          ...argument("ANSWER", m.answerValue, (s) => s),
          optional: true,
        },
        {
          ...argument("TEXT", m.customValue, (s) => s),
          optional: true,
        },
      ],
    },
  },
  func(
    this: CommandContext,
    flags: AnswerFlags,
    questionId: string,
    answer?: string,
    custom?: string,
  ) {
    const format: Format = { ...flags };
    return perform(this.process, "answer", format, async (signal) => {
      const count = [
        answer !== undefined,
        flags.yes,
        flags.no,
        flags.skip,
        flags.defer,
        flags.text !== undefined,
        flags.textFile !== undefined,
        flags.choice?.length || flags.custom?.length,
      ].filter(Boolean).length;
      if (count > 1) throw new UsageError((t) => t.answerConflict);
      if (!count && !canPrompt(flags))
        throw new UsageError((t) => t.provideAnswer);
      const client = await clientFor(flags, signal, "read");
      const found = await client.call("question", { questionId }, signal);
      if (found.status === "not-found")
        return report(
          flags,
          "answer",
          found,
          () => `${m.missingQuestion}  ${questionId}`,
          1,
        );
      const { runId, question } = found;
      const ids = { runId, questionId };
      format.question = ids;
      const next = action(m.next, cli(flags, "state", runId));
      const { status } = question;
      if (status !== "pending" && status !== "deferred") {
        const label = {
          answered: m.answered,
          skipped: m.skipped,
          cancelled: m.cancelled,
        }[status];
        return report(
          { ...flags, mark: status === "cancelled" ? "cancelled" : "failed" },
          "answer",
          { questionId, status },
          () => [m.questionClosed({ label, questionId }), next],
          1,
          ids,
        );
      }
      const submitted = await submission(
        question,
        flags,
        signal,
        answer,
        custom,
      );
      const receipt = await client.call(
        "answer",
        { questionId, answer: submitted },
        signal,
      );
      const invalid =
        receipt.status === "pending" && receipt.question.status !== "deferred";
      return report(
        {
          ...flags,
          mark: invalid
            ? "invalid"
            : receipt.status === "accepted" && !receipt.resumeRequired
              ? "done"
              : "waiting",
        },
        "answer",
        receipt,
        () => {
          if (receipt.status === "accepted")
            return [
              submitted.status === "skipped" ? m.skipped : m.acceptedAnswer,
              ...(receipt.resumeRequired
                ? [
                    m.resumeRequired,
                    action(m.next, cli(flags, "resume", runId)),
                  ]
                : [next]),
            ];
          if (receipt.question.status === "deferred")
            return [`${m.deferred}  ${questionId}`, next];
          const issues = receipt.question.issues.map((issue) =>
            [issue.path.join("."), issue.message].filter(Boolean).join("  "),
          );
          return [
            m.correctAnswer,
            ...issues,
            action(m.answerAgain, cli(flags, "answer", questionId)),
          ];
        },
        invalid ? 2 : 0,
        ids,
      );
    });
  },
});
