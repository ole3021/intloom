import { commandLine } from "./quote.ts";
import { location } from "./location.ts";
import { execFile } from "node:child_process";
import { resolve, join } from "node:path";
import { stat } from "node:fs/promises";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import type {
  HistorySummary,
  RunSummary,
  InputResources,
  RunState,
  RunOutcome,
} from "@intloom/kernel";
import {
  acquireKernel,
  authorizeProvider,
  observeRunHistory,
  probeKernel,
  type AcquireKernelOptions,
  type KernelClient,
} from "@intloom/kernel/client";
import {
  KernelEndpointUnavailableError,
  type KernelOperations,
  type KernelServiceInfo,
  type LoomSelection,
  type RunEffort,
  type SettingsScope,
} from "@intloom/kernel/protocol";
import type { AskSubmission, JsonValue } from "@intloom/loom-sdk/framework";
import { InputError } from "../input.ts";
import { loomTarget } from "../selection.ts";
import { common, ServiceError } from "../i18n/common.ts";
import { stopKernel } from "./kernel.ts";
import { environment, submitRun, resumeRun } from "./submit.ts";

export type Loaded = KernelOperations["resolveLoom"]["result"];
export type Row = RunSummary & {
  state?: Pick<
    RunState,
    "interruption" | "workflow" | "questions" | "phase" | "status"
  >;
};
export interface RunList {
  entries: readonly Row[];
  issues: readonly string[];
}
export interface RunView {
  state: RunState;
  history: readonly HistorySummary[];
  outcome?: RunOutcome;
  disconnected?: boolean;
}
export interface ServiceView {
  info?: KernelServiceInfo;
  active: readonly RunSummary[];
  confirmationRequired?: boolean;
}
export interface RunRequest {
  input: JsonValue;
  workDir?: string;
  envNames: readonly string[];
  inputResources?: InputResources;
  reasoningEffort?: RunEffort;
}
type Reply<K extends keyof KernelOperations> = Promise<
  KernelOperations[K]["result"]
>;
export interface WorkspaceApi {
  readonly dataDir?: string;
  providerCatalog(): Reply<"providerCatalog">;
  listProviders(
    input?: KernelOperations["listProviders"]["input"],
  ): Reply<"listProviders">;
  saveProvider(
    input: KernelOperations["saveProvider"]["input"],
  ): Reply<"saveProvider">;
  removeProvider(
    input: KernelOperations["removeProvider"]["input"],
  ): Reply<"removeProvider">;
  authorizeProvider(
    type: string,
    instance: string,
    action: "login" | "logout",
  ): Promise<void>;
  getSettings(scope: SettingsScope): Reply<"getSettings">;
  effectiveSettings(scope: SettingsScope): Reply<"effectiveSettings">;
  setSettings(
    input: KernelOperations["setSettings"]["input"],
  ): Reply<"setSettings">;
  setModel(input: KernelOperations["setModel"]["input"]): Reply<"setModel">;
  listRuns(
    text?: string,
    signal?: AbortSignal,
    progress?: (rows: RunList) => void,
  ): Promise<RunList>;
  listLooms(projectDir?: string): Reply<"listLooms">;
  listInstallations(): Reply<"listInstallations">;
  installLoom(
    input: KernelOperations["installLoom"]["input"],
  ): Reply<"installLoom">;
  setDefaultVersion(
    input: KernelOperations["useLoom"]["input"],
  ): Reply<"useLoom">;
  removeLoom(
    input: KernelOperations["removeLoom"]["input"],
  ): Reply<"removeLoom">;
  upgradeLoom(name: string): Reply<"upgradeLoom">;
  migrateLoom(loom: Loaded["loom"]): Reply<"migrateLoom">;
  resolveLoom(selection: LoomSelection): Promise<Loaded>;
  startRun(loaded: Loaded, request: RunRequest): Reply<"startRun">;
  watch(runId: string, signal: AbortSignal): AsyncIterable<RunView>;
  question(questionId: string): Reply<"question">;
  answer(questionId: string, answer: AskSubmission): Reply<"answer">;
  cancel(runId: string): Reply<"cancel">;
  pause(runId: string): Reply<"pause">;
  abandon(runId: string): Reply<"abandonResume">;
  previewResume(
    input: KernelOperations["previewResume"]["input"],
  ): Reply<"previewResume">;
  resume(
    runId: string,
    envNames: readonly string[],
    reasoningEffort?: RunEffort | null,
  ): Reply<"resume">;
  historyDetail(
    input: KernelOperations["historyDetail"]["input"],
  ): Reply<"historyDetail">;
  result(runId: string): Reply<"result">;
  locateFile(runId: string, path: string): Reply<"locateRunFile">;
  openFile(runId: string, path: string): Promise<void>;
  service(
    action: "status" | "start" | "stop" | "restart",
    force?: boolean,
    instanceId?: string,
    signal?: AbortSignal,
  ): Promise<ServiceView>;
}
export interface WorkspaceOptions {
  dataDir?: string;
  initialRunId?: string;
  initialLoom?: Loaded;
  initialProjectDir?: string;
  api: WorkspaceApi;
}
export class SubmissionUnknownError extends Error {
  readonly lookup?: string;
  constructor(requestId?: string, dataDir?: string) {
    super(common.unknown);
    if (requestId) this.lookup = commandLine(dataDir, "receipt", requestId);
  }
  describe(message: string) {
    return this.lookup
      ? `${message}
${this.lookup}`
      : message;
  }
}

function disconnected(error: unknown) {
  return (
    error instanceof TypeError ||
    error instanceof KernelEndpointUnavailableError ||
    (error instanceof DOMException && error.name === "TimeoutError")
  );
}

async function pages(
  client: KernelClient,
  filter: KernelOperations["runs"]["input"],
  signal?: AbortSignal,
  progress?: (rows: RunList) => void,
) {
  const rows = new Map<string, Row>();
  const issues = new Set<string>();
  const snapshot = (): RunList => ({
    entries: [...rows.values()],
    issues: [...issues],
  });
  let lastProgress = -Infinity;
  let cursor: string | undefined;
  do {
    const page = await client.call(
      "runs",
      {
        ...filter,
        order: "desc",
        ...(cursor && { cursor }),
      },
      signal,
    );
    const open = page.entries.filter((row) => row.status.kind === "open");
    for (const issue of page.issues ?? []) issues.add(issue.runId);
    for (const row of page.entries) rows.set(row.runId, row);
    if (!filter.active && open.length) {
      const entries = open.values();
      async function fill() {
        for (const row of entries) {
          const result = await client.call(
            "state",
            { runId: row.runId },
            signal,
          );
          if (result.status !== "found") continue;
          const {
            phase,
            status,
            questions,
            interruption,
            workflow,
            conclusion,
            updatedAt,
          } = result.snapshot.state;
          rows.set(row.runId, {
            ...row,
            phase,
            status,
            updatedAt,
            ...(conclusion && { conclusion: conclusion.status }),
            state: {
              phase,
              status,
              questions: questions.map(
                ({ draft: _draft, ...question }) => question,
              ),
              ...(interruption && { interruption }),
              ...(workflow && { workflow }),
            },
          });
        }
      }
      await Promise.all(Array.from({ length: Math.min(4, open.length) }, fill));
    }
    cursor = page.nextCursor;
    if (cursor && progress && performance.now() - lastProgress >= 150) {
      progress(snapshot());
      lastProgress = performance.now();
    }
  } while (cursor);
  return snapshot();
}

export function workspaceApi(
  initial: KernelClient,
  open = async (path: string) => {
    await promisify(execFile)(
      process.platform === "darwin" ? "open" : "xdg-open",
      [path],
    );
  },
): WorkspaceApi {
  const location = { dataDir: initial.info.dataDir };
  let current: KernelClient | undefined = initial;

  async function probe(signal?: AbortSignal) {
    current = await probeKernel(location, signal);
    return current;
  }
  async function connected(signal?: AbortSignal) {
    const client = current ?? (await probe(signal));
    if (!client) throw new ServiceError("stopped");
    return client;
  }
  function invalidate(client: KernelClient) {
    if (current === client) current = undefined;
  }
  async function read<T>(
    request: (client: KernelClient) => Promise<T>,
    signal?: AbortSignal,
    stopped?: T,
  ): Promise<T> {
    for (let retry = false; ; retry = true) {
      const client = current ?? (await probe(signal));
      if (!client) {
        if (stopped !== undefined) return stopped;
        throw new ServiceError("stopped");
      }
      try {
        return await request(client);
      } catch (error) {
        if (!disconnected(error)) throw error;
        invalidate(client);
        if (retry) throw error;
      }
    }
  }
  async function write<T>(
    request: (client: KernelClient) => Promise<T>,
    submission: boolean | string = false,
  ) {
    const client = await connected();
    try {
      return await request(client);
    } catch (error) {
      if (disconnected(error)) invalidate(client);
      if (
        submission &&
        (error instanceof TypeError || error instanceof SyntaxError)
      )
        throw new SubmissionUnknownError(
          typeof submission === "string" ? submission : undefined,
          location.dataDir,
        );
      throw error;
    }
  }
  async function status(
    client?: KernelClient,
    confirmationRequired = false,
    signal?: AbortSignal,
  ): Promise<ServiceView> {
    if (!client) return { active: [] };
    return {
      info: client.info,
      active: (await pages(client, { active: true }, signal)).entries,
      ...(confirmationRequired && { confirmationRequired }),
    };
  }
  const locateFile = (runId: string, path: string) =>
    read((c) => c.call("locateRunFile", { runId, path }));
  return {
    dataDir: location.dataDir,
    providerCatalog: () => read((c) => c.call("providerCatalog", {})),
    listProviders: (input = {}) => read((c) => c.call("listProviders", input)),
    saveProvider: (input) => write((c) => c.call("saveProvider", input)),
    removeProvider: (input) => write((c) => c.call("removeProvider", input)),
    authorizeProvider: (type, instance, action) =>
      authorizeProvider({ ...location, type, instance, action }),
    getSettings: (scope) => read((c) => c.call("getSettings", scope)),
    effectiveSettings: (scope) =>
      read((c) => c.call("effectiveSettings", scope)),
    setSettings: (input) => write((c) => c.call("setSettings", input)),
    setModel: (input) => write((c) => c.call("setModel", input)),
    listRuns(text, signal, progress) {
      return read(
        (client) =>
          pages(client, text?.trim() ? { text } : {}, signal, progress),
        signal,
      );
    },
    listLooms: (projectDir) =>
      read((c) => c.call("listLooms", projectDir ? { projectDir } : {})),
    listInstallations: () => read((c) => c.call("listInstallations", {})),
    installLoom: (input) => write((c) => c.call("installLoom", input)),
    setDefaultVersion: (input) => write((c) => c.call("useLoom", input)),
    removeLoom: (input) => write((c) => c.call("removeLoom", input)),
    upgradeLoom: (name) => write((c) => c.call("upgradeLoom", { name })),
    migrateLoom: (loom) => write((c) => c.call("migrateLoom", { loom })),
    resolveLoom: (selection) => read((c) => c.call("resolveLoom", selection)),
    async startRun(
      { loom, entryId },
      { input, envNames, workDir, inputResources, reasoningEffort },
    ) {
      const request = {
        requestId: randomUUID(),
        loom,
        ...(entryId && { entryId }),
        input,
        ...environment(envNames),
        ...(workDir && { workDir: resolve(workDir) }),
        ...(inputResources && { inputResources }),
        ...(reasoningEffort && { reasoningEffort }),
      };
      return write((c) => submitRun(c, request), request.requestId);
    },
    previewResume: (input) => read((c) => c.call("previewResume", input)),
    async resume(runId, names, reasoningEffort) {
      const request = {
        runId,
        ...environment(names),
        ...(reasoningEffort !== undefined && { reasoningEffort }),
      };
      return write((c) => resumeRun(c, request), true);
    },
    async cancel(runId) {
      return write((c) => c.call("cancel", { runId }));
    },
    pause: (runId) => write((c) => c.call("pause", { runId })),
    abandon: (runId) =>
      write((c) => c.call("abandonResume", { runId, confirmed: true })),
    async answer(questionId, answer) {
      return write((c) => c.call("answer", { questionId, answer }));
    },
    question: (questionId) => read((c) => c.call("question", { questionId })),
    result: (runId) => read((c) => c.call("result", { runId })),
    historyDetail: (input) => read((c) => c.call("historyDetail", input)),
    locateFile,
    async openFile(runId, path) {
      const found = await locateFile(runId, path);
      if (found.status !== "available")
        throw new Error(common.file(found.status));
      await open(found.path);
    },
    async service(action, force = false, instanceId, signal) {
      if (action === "status")
        return read<ServiceView>(
          (client) => status(client, false, signal),
          signal,
          { active: [] },
        );
      const previous = await probe(signal);
      if (action === "stop" || action === "restart") {
        if (instanceId && previous?.info.instanceId !== instanceId)
          throw new ServiceError("changed");
        if (previous) {
          if (force && !instanceId) throw new ServiceError("changed");
          const result = await stopKernel(previous.info, force, signal);
          if (result.status === "confirmation-required")
            return status(previous, true, signal);
          current = undefined;
        }
        if (action === "stop") return status();
      }
      const globalModulesDir =
        previous?.info.globalModulesDir ?? initial.info.globalModulesDir;
      try {
        current = await acquireKernel(
          {
            ...location,
            ...(globalModulesDir && { globalModulesDir }),
          },
          signal,
        );
      } catch (error) {
        if (action === "restart" && previous)
          throw new ServiceError("restart", error);
        throw error;
      }
      return status(current, false, signal);
    },
    async *watch(runId, signal) {
      const client = await connected(signal);
      yield* observeRunHistory(client, runId, {
        signal,
        onDisconnect() {
          current = undefined;
        },
        reconnect: () => probe(signal),
      });
    },
  };
}

export async function prepareWorkspace(options: {
  dataDir?: string;
  target?: string;
  runId?: string;
  confirmUpgrade?: AcquireKernelOptions["confirmUpgrade"];
}): Promise<WorkspaceOptions> {
  const { target, runId, dataDir, confirmUpgrade } = options;
  const selection = target
    ? await loomTarget(target, process.cwd()).catch((error) => {
        if (error instanceof InputError) throw new Error(common.target);
        throw error;
      })
    : undefined;
  const api = workspaceApi(
    await acquireKernel({
      ...location({ dataDir }),
      ...(confirmUpgrade && { confirmUpgrade }),
    }),
  );
  if (runId) return { api, initialRunId: runId };
  if (!selection) return { api };
  if ("directory" in selection) {
    const root = selection.directory;
    const project = await stat(join(root, "intloom.json")).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      },
    );
    if (project?.isFile()) return { api, initialProjectDir: root };
  }
  return { api, initialLoom: await api.resolveLoom(selection) };
}
