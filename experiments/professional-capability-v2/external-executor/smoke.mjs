import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { loadCode, partialContext, executeCode } from './partial-host.mjs';
const workspace = path.resolve('work'), logs = path.resolve('logs'), tempDir = path.resolve('temp');
for (const dir of [workspace, logs, tempDir]) await mkdir(dir, { recursive: true });
const input = { caseId: 'A', workspace, logs, smoke: true, gitCommits: false, model: 'gpt-6.2-astra', effort: 'xhigh' };
await writeFile('input.json', JSON.stringify(input, null, 2));
const trace = [], receipts = [], controller = new AbortController(), started = Date.now();
const timer = setTimeout(() => controller.abort(), 180000);
const record = { execution_type: 'real_model_external_executor_probe', requested: { model: input.model, effort: input.effort, sandbox: 'workspace-write' }, startedAt: new Date(started).toISOString(), trace, receipts, input };
try {
  const loaded = await loadCode('@professional-v2/parallel-agent-engineering-loom');
  record.output = await executeCode(loaded, input, partialContext({ workspace, tempDir, signal: controller.signal, trace, receipts }));
  record.marker = JSON.parse(await readFile(path.join(workspace, 'smoke-marker.json'), 'utf8'));
  record.markerPassed = isDeepStrictEqual(record.marker, { ready: true });
  if (!record.markerPassed) throw Error('Independent exact smoke marker check failed');
  record.exitCode = 0;
} catch (error) {
  record.exitCode = 1; record.error = { name: error.name, message: error.message, stack: error.stack };
} finally {
  clearTimeout(timer); record.durationMs = Date.now() - started;
  record.accessedMembers = [...new Set(trace)];
  await writeFile('result.json', JSON.stringify(record, null, 2));
}
console.log(JSON.stringify({ execution_type: record.execution_type, exitCode: record.exitCode, durationMs: record.durationMs, markerPassed: record.markerPassed ?? null }));
process.exitCode = record.exitCode;
