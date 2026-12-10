import { randomUUID } from "node:crypto";
import {
  askRequestSchema,
  askSubmissionSchema,
  createAnswerSchema,
  describeQuestion,
  type AskInput,
  type AskRequest,
  type AskResult,
  type JsonValue,
  type UserTools,
} from "@intloom/loom-sdk/framework";
import { LoomError } from "../errors.ts";

export interface PendingQuestion {
  readonly questionId: string;
  readonly question: AskInput;
  readonly status: "pending" | "deferred";
  readonly draft?: JsonValue;
  readonly issues: readonly {
    readonly path: readonly (string | number)[];
    readonly message: string;
  }[];
}

export type SubmissionResult =
  | { readonly status: "accepted" }
  | { readonly status: "pending"; readonly question: PendingQuestion };

export function createQuestionQueue(
  signal: AbortSignal,
  notify?: (interaction: PendingQuestion) => void,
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
    ask: <const Q extends AskRequest>(input: Q): Promise<AskResult<Q>> => {
      signal.throwIfAborted();
      const request = askRequestSchema.parse(input);
      const schema = createAnswerSchema(request);
      const interaction: PendingQuestion = {
        questionId: randomUUID(),
        question: describeQuestion(request),
        status: "pending",
        issues: [],
      };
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
  ): Promise<{ result: SubmissionResult; apply(): void }> {
    function requirePending() {
      signal.throwIfAborted();
      const pending = questions.get(id);
      if (!pending) throw new Error(`No pending question '${id}'`);
      return pending;
    }
    const pending = requirePending();
    const submission = askSubmissionSchema.parse(input);
    const { question } = pending.interaction;
    const accept = (value: unknown) => ({
      result: { status: "accepted" as const },
      apply() {
        requirePending();
        questions.delete(id);
        pending.resolve(value);
      },
    });
    let interaction: PendingQuestion;
    if (submission.status === "deferred") {
      if (!question.allowDefer)
        throw new LoomError(
          "validation",
          "This question does not allow deferring",
          {
            details: { questionId: id },
          },
        );
      interaction = { ...pending.interaction, status: "deferred" };
    } else if (submission.status === "skipped") {
      if (!question.allowSkip)
        throw new LoomError(
          "validation",
          "This question does not allow skipping",
          {
            details: { questionId: id },
          },
        );
      return accept(submission);
    } else {
      const answer = await pending.schema.safeParseAsync(submission.value);
      requirePending();
      if (answer.success) {
        return accept({ status: "answered", value: answer.data });
      }
      interaction = {
        ...pending.interaction,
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
    return {
      result: { status: "pending", question: structuredClone(interaction) },
      apply() {
        requirePending();
        pending.interaction = interaction;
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
