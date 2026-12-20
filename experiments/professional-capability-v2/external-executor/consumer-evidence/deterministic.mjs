import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { loadCode, partialContext } from './partial-host.mjs';
const loaded = await loadCode('@professional-v2/parallel-agent-engineering-loom');
const workspace = path.resolve('deterministic-work'), tempDir = path.resolve('deterministic-temp');
await mkdir(workspace, { recursive: true }); await mkdir(tempDir, { recursive: true });
const trace = [], receipts = [], context = partialContext({ workspace, tempDir, trace, receipts });
const checks = [], check = async (name, fn) => { await fn(); checks.push({ name, passed: true }); };
const input = { caseId: 'A', workspace, logs: path.resolve('logs'), gitCommits: false, smoke: true };
await check('public Code reader and async input defaults', async () => {
  assert.equal(loaded.definition.kind, 'code'); assert.equal(typeof loaded.definition.fn, 'function');
  const result = await loaded.inputSchema.parseAsync(input); assert.equal(result.model, 'gpt-6.2-astra'); assert.equal(result.effort, 'xhigh');
});
await check('schema rejects incorrect case and relative workspace', async () => {
  await assert.rejects(loaded.inputSchema.parseAsync({ ...input, caseId: 'B' }));
  await assert.rejects(loaded.inputSchema.parseAsync({ ...input, workspace: './relative' }));
});
await check('output schema accepts exact smoke shape and rejects invalid case', async () => {
  await loaded.definition.outputSchema.parseAsync({ case_id: 'A', execution_type: 'real_model_smoke', phase: null });
  await assert.rejects(loaded.definition.outputSchema.parseAsync({ case_id: 'B', execution_type: 'real_model_smoke', phase: null }));
});
await check('file write uses public input schema and writes real bytes', async () => {
  const file = path.join(tempDir, 'probe.txt'); await context.fs.write({ path: file, content: 'public-contract' });
  assert.equal(await readFile(file, 'utf8'), 'public-contract');
  await assert.rejects(context.fs.write({ path: 'relative', content: 'invalid' }));
});
await check('process exit receipt preserves nonzero exit and both output streams', async () => {
  const receipt = await context.process.run({ command: process.execPath, args: ['-e', 'console.log("out");console.error("err");process.exit(7)'], cwd: workspace });
  assert.equal(receipt.status, 'exited'); assert.equal(receipt.exitCode, 7); assert.equal(receipt.stdout, 'out\n'); assert.equal(receipt.stderr, 'err\n');
});
await check('process output cap is explicit', async () => {
  const receipt = await context.process.run({ command: process.execPath, args: ['-e', 'process.stdout.write("abcdefgh")'], cwd: workspace, maxOutputBytes: 4 });
  assert.equal(receipt.stdout, 'abcd'); assert.equal(receipt.truncated, true);
});
await check('timeout terminates real child process group', async () => {
  const receipt = await context.process.run({ command: process.execPath, args: ['-e', 'setInterval(()=>{},1000)'], cwd: workspace, timeoutMs: 50 });
  assert.equal(receipt.status, 'timed-out'); assert.equal(receipt.signal, 'SIGKILL');
});
await check('launch failure is a receipt', async () => {
  const receipt = await context.process.run({ command: path.join(workspace, 'does-not-exist'), args: [], cwd: workspace });
  assert.equal(receipt.status, 'launch-failed'); assert.ok(receipt.error);
});
await check('unsupported full Context members fail explicitly', () => {
  assert.throws(() => context.kernel, /Unsupported/); assert.throws(() => context.storage, /Unsupported/); assert.throws(() => context.fs.save, /Unsupported/);
});
const report = { checks, passed: checks.length, modelCalls: 0, manifest: loaded.manifest, accessedMembers: [...new Set(trace)], receipts };
await writeFile('deterministic.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify({ passed: checks.length, modelCalls: 0 }));
