import { spawn } from 'node:child_process';
import { writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('.', import.meta.url)), results = [];
for (const group of ['original', 'skill', 'loom']) {
  console.log(JSON.stringify({ event: 'evolution_start', group, at: new Date().toISOString() }));
  const child = spawn(process.execPath, [path.join(root, 'run-professional.mjs'), '--group', group, '--model', 'gpt-6.2-astra', '--effort', 'xhigh'], { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });
  const exit = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', (code, signal) => resolve({ code, signal })); });
  let result = null; try { result = JSON.parse(await readFile(path.join(root, 'runs', group, 'result.json'), 'utf8')); } catch {}
  results.push({ group, exit, resultPath: result ? path.join(root, 'runs', group, 'result.json') : null, runtimeCode: result?.runtime?.code ?? null, externalPassed: result?.externalAcceptance?.passed ?? null });
  await writeFile(path.join(root, 'execution-status.json'), JSON.stringify({ recordedAt: new Date().toISOString(), status: results.length === 3 ? 'completed' : 'running', results }, null, 2));
  console.log(JSON.stringify({ event: 'evolution_finished', ...results.at(-1), at: new Date().toISOString() }));
}
