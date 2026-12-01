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
} from "@intloom/loom-sdk";

export interface Interaction {
  readonly id: string;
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
  | { readonly status: "pending"; readonly interaction: Interaction };

export function createQuestionQueue(
  signal: AbortSignal,
  notify?: (interaction: Interaction) => void,
) {
  const questions = new Map<
    string,
    {
      interaction: Interaction;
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
      const interaction: Interaction = {
        id: randomUUID(),
        question: describeQuestion(request),
        status: "pending",
        issues: [],
      };
      return new Promise((resolve, reject) => {
        questions.set(interaction.id, {
          interaction,
          schema,
          resolve: (result) => resolve(result as AskResult<Q>),
          reject,
        });
        try {
          notify?.(structuredClone(interaction));
        } catch (error) {
          questions.delete(interaction.id);
          reject(error);
        }
      });
    },
  };

  function list(): readonly Interaction[] {
    return [...questions.values()].map(({ interaction }) =>
      structuredClone(interaction),
    );
  }

  function prepare(
    id: string,
    input: unknown,
  ): { result: SubmissionResult; apply(): void } {
    signal.throwIfAborted();
    const pending = questions.get(id);
    if (!pending) throw new Error(`No pending interaction '${id}'`);
    const submission = askSubmissionSchema.parse(input);
    const { question } = pending.interaction;
    const accept = (value: unknown) => ({
      result: { status: "accepted" as const },
      apply() {
        signal.throwIfAborted();
        questions.delete(id);
        pending.resolve(value);
      },
    });
    let interaction: Interaction;
    if (submission.status === "deferred") {
      if (!question.allowDefer)
        throw new Error("This question does not allow deferring");
      interaction = { ...pending.interaction, status: "deferred" };
    } else if (submission.status === "skipped") {
      if (!question.allowSkip)
        throw new Error("This question does not allow skipping");
      return accept(submission);
    } else {
      const answer = pending.schema.safeParse(submission.value);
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
      result: { status: "pending", interaction: structuredClone(interaction) },
      apply() {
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
    private readonly notify?: (interaction: Interaction) => void,
  ) {
    this.#queue = createQuestionQueue(signal, notify);
    this.user = this.#queue.user;
  }
  list(): readonly Interaction[] {
    return this.#queue.list();
  }
  submit(id: string, input: unknown): SubmissionResult {
    const { result, apply } = this.#queue.prepare(id, input);
    apply();
    if (result.status === "pending") this.notify?.(result.interaction);
    return result;
  }
}
