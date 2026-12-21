import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  askRequestSchema,
  askSubmissionSchema,
  createAnswerSchema,
  describeQuestion,
  type AskInput,
  type AskRequest,
  type AskResult,
  type AskSubmission,
  type JsonValue,
  type UserTools,
} from "@intloom/loom-sdk/framework";
import { LoomError } from "../errors.ts";

export interface PendingQuestion {
  readonly questionId: string;
  readonly question: AskInput;
  readonly status: "pending" | "deferred";
  readonly draft?: JsonValue | undefined;
  readonly issues: readonly {
    readonly path: readonly (string | number)[];
    readonly message: string;
  }[];
}

export type SubmissionResult =
  | { readonly status: "accepted"; readonly resumeRequired?: true }
  | { readonly status: "pending"; readonly question: PendingQuestion };

export type AcceptedAnswer = Exclude<AskSubmission, { status: "deferred" }>;
export type ValidatedSubmission =
  | { result: { status: "accepted" }; accepted: AcceptedAnswer }
  | {
      result: { status: "pending"; question: PendingQuestion };
      accepted?: never;
    };

export async function validateSubmission(
  pending: PendingQuestion,
  submission: AskSubmission,
  schema = createAnswerSchema(pending.question),
): Promise<ValidatedSubmission> {
  const { question, questionId } = pending;
  let interaction: PendingQuestion;
  if (submission.status === "deferred") {
    if (!question.allowDefer)
      throw new LoomError(
        "validation",
        "This question does not allow deferring",
        {
          details: { questionId },
        },
      );
    interaction = { ...pending, status: "deferred" };
  } else if (submission.status === "skipped") {
    if (!question.allowSkip)
      throw new LoomError(
        "validation",
        "This question does not allow skipping",
        {
          details: { questionId },
        },
      );
    return { result: { status: "accepted" }, accepted: submission };
  } else {
    const answer = await schema.safeParseAsync(submission.value);
    if (answer.success)
      return {
        result: { status: "accepted" },
        accepted: {
          status: "answered",
          value: answer.data as typeof submission.value,
        },
      };
    interaction = {
      ...pending,
      status: "pending",
      draft: submission.value,
      issues: answer.error.issues.map(({ path, message }) => ({
        path: path.map((part) =>
          typeof part === "symbol" ? String(part) : part,
        ),
        message,
      })),
    };
  }
  return { result: { status: "pending", question: interaction } };
}

export function createQuestionQueue(
  signal: AbortSignal,
  notify?: (interaction: PendingQuestion) => void,
  previous?: (
    question: AskInput,
  ) => Promise<
    { submitted: AskSubmission; accepted: AcceptedAnswer } | undefined
  >,
) {
  const questions = new Map<
    string,
    {
      interaction: PendingQuestion;
      schema: ReturnType<typeof createAnswerSchema>;
      resolve: (result: unknown) => void;
      reject: (error: unknown) => void;
    }
  >();

  signal.addEventListener(
    "abort",
    () => {
      for (const pending of questions.values()) pending.reject(signal.reason);
      questions.clear();
    },
    { once: true },
  );
  const user: UserTools = {
    ask: async <const Q extends AskRequest>(
      input: Q,
    ): Promise<AskResult<Q>> => {
      signal.throwIfAborted();
      const request = askRequestSchema.parse(input);
      const schema = createAnswerSchema(request);
      const interaction: PendingQuestion = {
        questionId: randomUUID(),
        question: describeQuestion(request),
        status: "pending",
        issues: [],
      };
      if (request.key && previous) {
        const prior = await previous(interaction.question);
        if (prior) {
          const checked = await validateSubmission(
            interaction,
            prior.submitted,
            schema,
          );
          signal.throwIfAborted();
          if (isDeepStrictEqual(checked.accepted, prior.accepted))
            return prior.accepted as AskResult<Q>;
        }
        signal.throwIfAborted();
      }
      return new Promise((resolve, reject) => {
        questions.set(interaction.questionId, {
          interaction,
          schema,
          resolve: (result) => resolve(result as AskResult<Q>),
          reject,
        });
        try {
          notify?.(structuredClone(interaction));
        } catch (error) {
          questions.delete(interaction.questionId);
          reject(error);
        }
      });
    },
  };

  function list(): readonly PendingQuestion[] {
    return [...questions.values()].map(({ interaction }) =>
      structuredClone(interaction),
    );
  }

  async function prepare(
    id: string,
    input: unknown,
  ): Promise<ValidatedSubmission & { apply(): void }> {
    function requirePending() {
      signal.throwIfAborted();
      const pending = questions.get(id);
      if (!pending) throw new Error(`No pending question '${id}'`);
      return pending;
    }
    const pending = requirePending();
    const submission = askSubmissionSchema.parse(input);
    const checked = await validateSubmission(
      pending.interaction,
      submission,
      pending.schema,
    );
    requirePending();
    return {
      ...checked,
      apply() {
        requirePending();
        if (checked.result.status === "pending")
          pending.interaction = structuredClone(checked.result.question);
        else {
          questions.delete(id);
          pending.resolve(checked.accepted);
        }
      },
    };
  }
  return { user, list, prepare };
}

export class Interactions {
  readonly #queue: ReturnType<typeof createQuestionQueue>;
  readonly user: UserTools;

  constructor(
    signal: AbortSignal,
    private readonly notify?: (interaction: PendingQuestion) => void,
  ) {
    this.#queue = createQuestionQueue(signal, notify);
    this.user = this.#queue.user;
  }
  list(): readonly PendingQuestion[] {
    return this.#queue.list();
  }
  async submit(id: string, input: unknown): Promise<SubmissionResult> {
    const { result, apply } = await this.#queue.prepare(id, input);
    apply();
    if (result.status === "pending") this.notify?.(result.question);
    return result;
  }
}
