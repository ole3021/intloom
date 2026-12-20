import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSessionMetrics } from '../../execution/reporting-metrics.mjs';
const root = fileURLToPath(new URL('.', import.meta.url)), experiment = path.resolve(root, '../..');
const args = process.argv.slice(2), option = (key, fallback) => args.includes(key) ? args[args.indexOf(key) + 1] : fallback;
if (args.includes('--help')) { console.log('node run-professional.mjs --group original|skill|loom [--model gpt-6.2-astra] [--effort xhigh]'); process.exit(0); }
const group = option('--group', null); assert.ok(['original', 'skill', 'loom'].includes(group), 'Select exactly one --group; coordinator controls scheduling');
const model = option('--model', 'gpt-6.2-astra'), effort = option('--effort', 'xhigh');
const prepared = JSON.parse(await readFile(path.join(root, 'prepared.json'), 'utf8')), pkg = prepared.packages.find(p => p.group === group);
const dir = path.join(root, 'runs', group), workspace = path.join(dir, 'work'), logs = path.join(dir, 'logs');
try { await stat(path.join(dir, 'started.json')); throw Error('Existing attempt retained; choose a fresh isolated copy for a separately recorded rerun'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
await mkdir(workspace, { recursive: true }); await mkdir(logs, { recursive: true });
const input = { caseId: 'A', workspace, logs, model, effort, gitCommits: true };
await writeFile(path.join(dir, 'input.json'), JSON.stringify(input, null, 2));
const installed = path.join(prepared.consumer, 'node_modules', pkg.name);
const launchArgs = group === 'loom' ? [path.join(experiment, 'harness/kernel-driver.mjs'), 'start', '--built', installed, '--work-dir', workspace, '--data-dir', path.join(dir, 'kernel-data'), '--input-file', path.join(dir, 'input.json'), '--env', 'HOME', '--kernel-module', path.join(prepared.consumer, 'node_modules/@intloom/kernel/dist/index.js')] : [path.join(installed, group === 'skill' ? 'scripts/run.mjs' : 'bin/run.mjs'), '--input', path.join(dir, 'input.json')];
async function command(commandArgs, prefix) {
  const out = createWriteStream(prefix + '.stdout'), err = createWriteStream(prefix + '.stderr'), start = Date.now();
  const child = spawn(process.execPath, commandArgs, { cwd: workspace, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.pipe(out); child.stderr.pipe(err);
  const exit = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', (code, signal) => resolve({ code, signal })); });
  await Promise.all([new Promise(r => out.closed ? r() : out.once('close', r)), new Promise(r => err.closed ? r() : err.once('close', r))]);
  return { ...exit, durationMs: Date.now() - start };
}
const started = { startedAt: new Date().toISOString(), executionType: 'real_model_evolution', group, caseId: 'A', version: '1.1.0', archiveSha256: pkg.archiveSha256, modelRequested: model, effortRequested: effort, providerSnapshot: null, launchArgs };
await writeFile(path.join(dir, 'started.json'), JSON.stringify(started, null, 2));
const runtime = await command(launchArgs, path.join(dir, 'runtime'));
const evaluator = await command([path.join(experiment, 'evaluation/evaluate.mjs'), '--case', 'A', '--workspace', workspace, '--output', path.join(dir, 'external-evaluation.json')], path.join(dir, 'external-evaluator'));
const optional = async file => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; } };
const result = { ...started, finishedAt: new Date().toISOString(), runtime, externalEvaluator: evaluator, externalAcceptance: await optional(path.join(dir, 'external-evaluation.json')), internalNodeAcceptance: await optional(path.join(logs, 'evolution-acceptance.json')), reviewer: await optional(path.join(logs, 'final-review.json')), regressionTests: await optional(path.join(logs, 'internal-tests.json')), modelObserved: null, effortObserved: null, metrics: await readSessionMetrics(logs), limits: ['One isolated evolution sample, not formal/reuse', 'Not a causal quality-improvement comparison', 'Requested model recorded; exact session configuration must be independently confirmed after execution'] };
await writeFile(path.join(dir, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ group, runtime: runtime.code, externalPassed: result.externalAcceptance?.passed ?? null, reviewerAccepted: result.reviewer?.accepted ?? null, completedSessions: result.metrics.completed_agent_sessions, result: path.join(dir, 'result.json') }));
process.exitCode = runtime.code === 0 && result.externalAcceptance?.passed === true ? 0 : 1;
