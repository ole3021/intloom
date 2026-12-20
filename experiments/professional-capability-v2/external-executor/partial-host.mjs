import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compiledLoomSchema, readDefinition, readSchema, fileInputs, processInputSchema } from '@intloom/loom-sdk/framework';

export async function loadCode(packageName) {
  const manifest = compiledLoomSchema.parse(JSON.parse(await readFile(fileURLToPath(import.meta.resolve(packageName + '/loom.json')), 'utf8')));
  if (manifest.entry.kind !== 'code' || manifest.entry.module !== manifest.inputSchema?.module) throw Error('This probe only supports the selected Code entry and its schema');
  const namespace = await import(packageName);
  const definition = readDefinition(namespace, manifest.entry.export, 'code');
  const input = readSchema(namespace, manifest.inputSchema.export);
  if (!definition.ok || !input.ok) throw Error(JSON.stringify({ definition, input }));
  return { manifest, definition: definition.value, inputSchema: input.value };
}

export function partialContext({ workspace, tempDir, signal = new AbortController().signal, trace = [], receipts = [] }) {
  const checked = (name, value) => new Proxy(value, { get(target, key) {
    if (typeof key === 'symbol') return Reflect.get(target, key);
    trace.push(name + '.' + key);
    if (!(key in target)) throw Error('Unsupported partial Context member: ' + name + '.' + key);
    return target[key];
  } });
  const fs = checked('context.fs', { async write(raw) {
    signal.throwIfAborted();
    const input = fileInputs.write.parse(raw);
    await mkdir(path.dirname(input.path), { recursive: true });
    await writeFile(input.path, input.content);
  } });
  const processTools = checked('context.process', { async run(raw) {
    signal.throwIfAborted();
    const input = processInputSchema.parse(raw), start = Date.now();
    const child = spawn(input.command, input.args, { cwd: input.cwd, env: { ...process.env, ...input.env }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let bytes = 0, truncated = false, timedOut = false, launchError, timer;
    const chunks = { stdout: [], stderr: [] }, limit = input.maxOutputBytes ?? 1048576;
    const capture = channel => data => {
      const kept = data.subarray(0, Math.max(0, limit - bytes));
      chunks[channel].push(kept); bytes += data.length; truncated ||= bytes > limit;
    };
    child.stdout.on('data', capture('stdout'));
    child.stderr.on('data', capture('stderr'));
    const stop = () => {
      if (child.pid) { try { process.kill(-child.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; } }
    };
    const onAbort = () => stop();
    signal.addEventListener('abort', onAbort, { once: true });
    if (input.timeoutMs) timer = setTimeout(() => { timedOut = true; stop(); }, input.timeoutMs);
    const [exitCode, childSignal] = await new Promise(resolve => {
      child.once('error', error => { launchError = error.message; });
      child.once('close', (code, receivedSignal) => resolve([code, receivedSignal]));
    });
    clearTimeout(timer); signal.removeEventListener('abort', onAbort); stop();
    const receipt = { status: launchError ? 'launch-failed' : timedOut ? 'timed-out' : childSignal ? 'signaled' : 'exited', exitCode, signal: childSignal,
      stdout: Buffer.concat(chunks.stdout).toString(), stderr: Buffer.concat(chunks.stderr).toString(), truncated,
      command: input.command, args: input.args, cwd: input.cwd, startedAt: new Date(start).toISOString(), durationMs: Date.now() - start,
      ...(launchError ? { error: launchError } : {}) };
    receipts.push(receipt);
    return receipt;
  } });
  return checked('context', { mode: 'run', workDir: workspace, tempDir, signal, fs, process: processTools });
}

export async function executeCode(loaded, rawInput, context) {
  const input = await loaded.inputSchema.parseAsync(rawInput);
  const fn = loaded.definition.fn;
  const value = await fn(input, context);
  const output = loaded.definition.outputSchema ? await loaded.definition.outputSchema.parseAsync(value) : value;
  return JSON.parse(JSON.stringify(output));
}
