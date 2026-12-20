import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { isAbsolute, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import {
  agentCallSchema,
  compiledLoomSchema,
  loomInputSchema,
  processInputSchema,
  readDefinition,
  readEntryTransform,
  readSchema,
  workflowStepResultSchema,
} from "@intloom/loom-sdk/framework";

const emptyToolInput = z.strictObject({});

function unsupported(capability) {
  throw new Error(`Unsupported external-executor capability: ${capability}`);
}

function selected(read) {
  if (!read.ok) throw new Error(JSON.stringify(read.issues));
  return read.value;
}

function json(value, allowVoid = false) {
  if (value === undefined && allowVoid) return value;
  return z.json().parse(value);
}

function freeze(value) {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
}

async function runCommand(input, signal) {
  const request = processInputSchema.parse(input);
  const startedAt = new Date().toISOString();
  const started = performance.now();
  const limit = request.maxOutputBytes ?? 65_536;
  let total = 0;
  let truncated = false;
  let timedOut = false;
  let failure;
  let stdout = "";
  let stderr = "";
  const capture = (chunk) => {
    const retained = chunk.subarray(0, Math.max(0, limit - total));
    total += chunk.length;
    if (total > limit) truncated = true;
    return retained.toString("utf8");
  };
  const child = spawn(request.command, request.args, {
    cwd: request.cwd,
    env: {
      PATH: process.env.PATH ?? "",
      ...(process.env.TMPDIR && { TMPDIR: process.env.TMPDIR }),
      ...request.env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const abort = () => child.kill("SIGKILL");
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill("SIGKILL");
  }, request.timeoutMs ?? 30_000);
  child.stdout.on("data", (chunk) => {
    stdout += capture(chunk);
  });
  child.stderr.on("data", (chunk) => {
    stderr += capture(chunk);
  });
  child.on("error", (error) => {
    failure = error.message;
  });
  try {
    const [exitCode, exitSignal] = await new Promise((done) =>
      child.on("close", (...result) => done(result)),
    );
    return {
      status: failure
        ? "launch-failed"
        : timedOut
          ? "timed-out"
          : exitSignal
            ? "signaled"
            : "exited",
      exitCode,
      signal: exitSignal,
      stdout,
      stderr,
      truncated,
      command: request.command,
      args: request.args,
      cwd: request.cwd,
      startedAt,
      durationMs: performance.now() - started,
      ...(failure && { error: failure }),
    };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

export async function executeLoom({
  directory,
  input,
  workDir,
  invokeAgent,
  signal = new AbortController().signal,
  maxAgentCalls = Infinity,
  maxToolCalls = 100,
}) {
  const events = [];
  const counts = { agentCalls: 0, codeCalls: 0, toolCalls: 0, processCalls: 0 };
  const files = [];
  const outputs = [];
  const event = (type, detail = {}) =>
    events.push({ sequence: events.length + 1, type, ...detail });
  const check = () => signal.throwIfAborted();
  let stage = "load";
  try {
    check();
    directory = resolve(directory);
    workDir = resolve(workDir);
    await mkdir(workDir, { recursive: true });
    const manifest = compiledLoomSchema.parse(
      JSON.parse(await readFile(resolve(directory, "loom.json"), "utf8")),
    );
    if (manifest.usage !== "standalone") unsupported("project package binding");
    if (manifest.agent) unsupported("conversational Agent");
    const load = (reference) =>
      import(pathToFileURL(resolve(directory, reference.module)).href);
    const entry = selected(
      readDefinition(
        await load(manifest.entry),
        manifest.entry.export,
        manifest.entry.kind,
      ),
    );
    const tempDir = resolve(workDir, ".executor-tmp", randomUUID());
    await mkdir(tempDir, { recursive: true });
    const runId = `EXT-${randomUUID()}`;
    const startedAt = new Date().toISOString();
    const store = new Map();
    const path = (value) => resolve(workDir, value);
    const unsupportedTools = (name) =>
      new Proxy(
        {},
        { get: (_, key) => () => unsupported(`${name}.${String(key)}`) },
      );
    const scope = (options) => {
      if (options?.scope && options.scope !== "run")
        unsupported("Loom-scoped persistent Store");
    };
    const context = {
      mode: "run",
      runId,
      startedAt,
      workDir,
      tempDir,
      signal,
      loom: Object.freeze({
        name: manifest.package.name,
        version: manifest.package.version,
        schemaVersion: manifest.schemaVersion,
      }),
      runtime: Object.freeze({
        locale: Intl.DateTimeFormat().resolvedOptions().locale,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        platform: process.platform,
        arch: process.arch,
        nodeVersion: process.version,
      }),
      get kernel() {
        return unsupported("Kernel identity");
      },
      fs: {
        async read({ path: target }) {
          check();
          return readFile(path(target), "utf8");
        },
        async write({ path: target, content }) {
          check();
          await writeFile(path(target), content, "utf8");
        },
        async mkdir({ path: target }) {
          check();
          await mkdir(path(target), { recursive: true });
        },
        async save({ path: target, content, overwrite = false, description }) {
          check();
          const absolute = path(target);
          const rel = relative(workDir, absolute);
          if (!rel || rel === ".." || rel.startsWith("../") || isAbsolute(rel))
            throw new Error("Saved output must be inside workDir");
          await writeFile(absolute, content, {
            encoding: "utf8",
            flag: overwrite ? "w" : "wx",
          });
          files.push({ path: rel, ...(description && { description }) });
          event("file_saved", { path: rel });
        },
      },
      storage: {
        async get(key, options) {
          check();
          scope(options);
          return structuredClone(store.get(key));
        },
        async set(key, value, options) {
          check();
          scope(options);
          store.set(key, structuredClone(json(value)));
        },
        async delete(key, options) {
          check();
          scope(options);
          store.delete(key);
        },
        list() {
          unsupported("storage.list");
        },
      },
      process: {
        async run(request) {
          check();
          counts.processCalls++;
          event("process_started");
          const receipt = await runCommand(request, signal);
          event("process_completed", {
            status: receipt.status,
            exitCode: receipt.exitCode,
          });
          check();
          return receipt;
        },
      },
      user: unsupportedTools("user"),
    };
    for (const operation of ["stat", "list", "remove", "mkdtemp"])
      context.fs[operation] = () => unsupported(`fs.${operation}`);
    const parse = async (schema, value) =>
      schema ? schema.parseAsync(value) : value;
    async function invoke(
      definition,
      incoming,
      { inputSchema, outputSchema, entryCall = false, stepName } = {},
    ) {
      check();
      if (definition.kind === "code") {
        stage = "code.input";
        const prepared = await parse(
          entryCall ? undefined : (inputSchema ?? definition.inputSchema),
          incoming,
        );
        json(prepared, true);
        stage = "code.execute";
        counts.codeCalls++;
        event("code_started", { ...(stepName && { stepName }) });
        const raw = await definition.fn(prepared, context);
        check();
        json(raw, true);
        stage = "code.output";
        const value = await parse(outputSchema ?? definition.outputSchema, raw);
        json(value, true);
        event("code_completed", { ...(stepName && { stepName }) });
        return value;
      }
      if (definition.kind !== "agent")
        unsupported(`execution kind ${definition.kind}`);
      stage = "agent.input";
      const prepared = await parse(inputSchema, incoming);
      const call = agentCallSchema.parse(
        typeof prepared === "string" ? { prompt: prepared } : prepared,
      );
      if (!call.prompt.trim())
        throw new Error("Agent requires a non-empty prompt");
      let instructions =
        call.instructions ??
        (typeof definition.instructions === "function"
          ? await definition.instructions({
              mode: "run",
              runId,
              startedAt,
              workDir,
              tempDir,
              prompt: call.prompt,
            })
          : definition.instructions);
      for (const skill of definition.skills ?? []) {
        const content = await readFile(
          resolve(directory, skill, "SKILL.md"),
          "utf8",
        );
        instructions += `\n\n${content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "")}`;
      }
      const resultSchema = definition.resultSchema
        ? z.toJSONSchema(definition.resultSchema, { io: "input" })
        : undefined;
      if (resultSchema)
        instructions += `\n\nReturn one JSON value matching this schema without Markdown fences or surrounding prose:\n${JSON.stringify(resultSchema)}`;
      let toolQueue = Promise.resolve();
      let toolFailure;
      const tools = (definition.tools ?? []).map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: z.toJSONSchema(tool.inputSchema ?? emptyToolInput, {
          io: "input",
        }),
        execute(arguments_) {
          const execution = toolQueue.then(async () => {
            check();
            if (++counts.toolCalls > maxToolCalls)
              throw new Error("External executor tool-call budget exceeded");
            event("tool_started", { name: tool.name });
            const value = await invoke(tool, arguments_, {
              inputSchema: tool.inputSchema ?? emptyToolInput,
              stepName,
            });
            event("tool_completed", { name: tool.name });
            return value;
          });
          toolQueue = execution.catch((error) => {
            toolFailure = error;
          });
          return execution;
        },
      }));
      stage = "agent.execute";
      if (counts.agentCalls >= maxAgentCalls)
        throw new Error("External executor Agent-call budget exceeded");
      if (typeof invokeAgent !== "function")
        unsupported("host Agent adapter is missing");
      counts.agentCalls++;
      event("agent_started", { ...(stepName && { stepName }) });
      const response = await invokeAgent({
        prompt: call.prompt,
        instructions,
        resultSchema,
        tools,
        thinking: definition.thinking,
        signal,
        stepName,
      });
      await toolQueue;
      if (toolFailure) throw toolFailure;
      check();
      const text = typeof response === "string" ? response : response.text;
      if (typeof text !== "string")
        throw new Error("Host Agent must return final text");
      stage = "agent.output";
      let value = definition.resultSchema
        ? await definition.resultSchema.parseAsync(JSON.parse(text))
        : text;
      if (outputSchema && outputSchema !== definition.resultSchema)
        value = await outputSchema.parseAsync(value);
      json(value, true);
      event("agent_completed", { ...(stepName && { stepName }) });
      return value;
    }
    stage = "public_input";
    let inputSchema = loomInputSchema;
    if (manifest.inputSchema) {
      const reference = manifest.inputSchema;
      const namespace = await load(reference);
      inputSchema = reference.property
        ? selected(
            readSchema(
              {
                inputSchema: namespace[reference.export]?.[reference.property],
              },
              "inputSchema",
            ),
          )
        : selected(readSchema(namespace, reference.export));
    }
    const publicInput = json(await inputSchema.parseAsync(input));
    let incoming = publicInput;
    if (manifest.fromEntryInput) {
      stage = "entry_adapter";
      incoming = json(
        await selected(
          readEntryTransform(
            await load(manifest.fromEntryInput),
            manifest.fromEntryInput.export,
          ),
        )(publicInput),
        true,
      );
    }
    let value;
    if (entry.kind !== "workflow") {
      if (
        entry.kind === "agent" &&
        !manifest.inputSchema &&
        !manifest.fromEntryInput
      ) {
        if (
          (publicInput.files?.length ?? 0) ||
          (publicInput.folders?.length ?? 0)
        )
          unsupported("Agent attached input resources");
        incoming = publicInput.prompt ?? "";
      }
      value = await invoke(entry, incoming, { entryCall: true });
    } else {
      const steps = {};
      let previous;
      let terminal = {};
      for (let position = 0; position < entry.steps.length; ) {
        check();
        const step = entry.steps[position];
        const view = freeze(
          structuredClone({
            name: step.name,
            ...(previous && { previous: { name: previous } }),
            input: publicInput,
            steps,
          }),
        );
        event("step_started", { name: step.name });
        stage = "workflow.input_transform";
        const prepared = step.input?.transform
          ? await step.input.transform(incoming, view)
          : incoming;
        const result = await invoke(step.exec, prepared, {
          inputSchema: step.input?.schema,
          outputSchema: step.output?.schema,
          stepName: step.name,
        });
        stage = "workflow.output_transform";
        const transformed = step.output?.transform
          ? await step.output.transform(result, view)
          : result === undefined
            ? {}
            : { data: result };
        terminal = workflowStepResultSchema.parse(transformed ?? {});
        steps[step.name] = terminal;
        incoming = terminal;
        previous = step.name;
        event("step_committed", {
          name: step.name,
          ...(terminal.next && { next: terminal.next }),
        });
        if (terminal.next === "_completed_") break;
        if (terminal.next === undefined) position++;
        else {
          const target = step.next?.[terminal.next];
          if (target === "_completed_") break;
          const nextPosition = entry.steps.findIndex(
            ({ name }) => name === target,
          );
          if (nextPosition <= position)
            throw new Error(`Unknown or non-forward route: ${terminal.next}`);
          position = nextPosition;
        }
      }
      value = Object.hasOwn(terminal, "data") ? terminal.data : terminal.error;
    }
    check();
    stage = "outputs";
    for (const [name, declared] of Object.entries(manifest.output ?? {})) {
      for (const target of declared.type === "files"
        ? declared.paths
        : [declared.path]) {
        try {
          const information = await stat(path(target));
          outputs.push({
            name,
            path: target,
            exists: true,
            validType:
              declared.type === "folder"
                ? information.isDirectory()
                : information.isFile(),
          });
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
          outputs.push({ name, path: target, exists: false, validType: false });
        }
      }
    }
    event("execution_completed");
    return {
      status: "succeeded",
      ...(value !== undefined && { value }),
      events,
      counts,
      files,
      outputs,
    };
  } catch (error) {
    const status = signal.aborted ? "cancelled" : "failed";
    event("execution_failed", { stage });
    return {
      status,
      error: {
        name: error.name ?? "Error",
        message: error.message ?? String(error),
        stage,
      },
      events,
      counts,
      files,
      outputs,
    };
  }
}
