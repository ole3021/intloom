import {
  acceptedAnswerSchema,
  askSubmissionSchema,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import { LoomError, fromErrorData } from "../errors.ts";
import { executionResultSchema } from "../executions/contracts.ts";
import { launchExecution } from "../executions/process/launch.ts";
import { processBinding } from "../executions/process/host.ts";
import { getRuntimeInfo } from "../executions/runtime-info.ts";
import type { openBuilds } from "../installations/artifacts.ts";
import { selectEntry } from "../installations/compiled.ts";
import {
  validateSubmission,
  type PendingQuestion,
  type ValidatedSubmission,
} from "../tools/interactions.ts";
import { pendingQuestionSchema, type Question } from "./contracts.ts";
import type { RunRecords } from "./records.ts";

const checkedSchema = z.union([
  z.strictObject({
    result: z.strictObject({ status: z.literal("accepted") }),
    accepted: acceptedAnswerSchema,
  }),
  z.strictObject({
    result: z.strictObject({
      status: z.literal("pending"),
      question: pendingQuestionSchema,
    }),
  }),
]);

export async function answerWorkflowQuestion(
  runId: string,
  current: Question,
  raw: unknown,
  options: {
    runs: RunRecords;
    builds: ReturnType<typeof openBuilds>;
    nodePath: string;
    kernelVersion: string;
    signal: AbortSignal;
    env: Readonly<Record<string, string>>;
  },
) {
  const { runs, builds, signal, kernelVersion, nodePath, env } = options;
  const { questionId, question, draft, status, issues, step } = current;
  const run = runs.require(runId);
  if (
    (status !== "pending" && status !== "deferred") ||
    !step ||
    run.workflow?.waitingFor !== questionId ||
    run.phase !== "running"
  )
    throw new LoomError(
      "validation",
      "Resume the Workflow before answering a pending question",
    );
  if (runs.processStatus(runId) !== "stopped")
    throw new LoomError("execution", "Workflow processes have not stopped");
  const answer = askSubmissionSchema.parse(raw);
  const pending: PendingQuestion = {
    questionId,
    question,
    status,
    issues,
    ...(draft !== undefined && { draft }),
  };
  let checked: ValidatedSubmission | undefined;
  if (current.validation === "definition" && answer.status === "answered") {
    const bound = await builds.restore(run.loom);
    signal.throwIfAborted();
    const context = {
      kernel: { version: kernelVersion },
      loom: {
        name: run.loom.name,
        version: run.loom.version,
        loomProtocol: run.loom.loomProtocol,
      },
      runtime: getRuntimeInfo(),
    };
    let failure: Error | undefined;
    const validator = await launchExecution({
      nodePath,
      workDir: run.workDir,
      env,
      registerProcess: () => runs.registerProcess(runId, "execution"),
      async handle(operation, data) {
        if (operation === "ready")
          return {
            ...processBinding(
              run,
              selectEntry(bound, run.entryId),
              bound.skills,
              context,
            ),
            validation: { pending, submission: answer },
          };
        if (operation === "question.validated") {
          checked = checkedSchema.parse(data);
          return;
        }
        if (operation === "done") {
          const { result } = executionResultSchema.parse(data);
          if (result.status !== "succeeded")
            failure = fromErrorData(result.error);
          return;
        }
        throw new Error("Only question validation is available");
      },
    });
    const abort = () => validator.cancel("Validation cancelled", 0);
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
    const exit = await validator.done.finally(() =>
      signal.removeEventListener("abort", abort),
    );
    if (failure) throw failure;
    if (!checked || exit.error)
      throw new LoomError(
        "execution",
        "Could not validate the Workflow answer",
        { cause: exit.error },
      );
  } else checked = await validateSubmission(pending, answer);
  signal.throwIfAborted();
  runs.answer(runId, { questionId, answer, ...checked });
  return checked.result;
}
