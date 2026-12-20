import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
if (args.includes('--help')) { console.log('node evolution-acceptance.mjs --workspace DIR --output FILE'); process.exit(0); }
const value = name => args[args.indexOf(name) + 1];
if (!args.includes('--workspace') || !args.includes('--output')) throw new Error('Expected --workspace and --output');
const workspace = path.resolve(value('--workspace')), output = path.resolve(value('--output'));
const checks = [];
async function check(name, fn) { try { await fn(); checks.push({ name, passed: true }); } catch (error) { checks.push({ name, passed: false, error: String(error) }); } }
const rows = [
  { label: 'review', effort: 9, lane: 'ready' },
  { label: 'draft', effort: null, lane: 'ready' },
  { label: 'validate', effort: 4, lane: 'ready' },
  { label: 'archive', lane: 'done' },
  { label: 'publish', effort: 9, lane: 'ready' },
];
let execute;
await check('public execute module is importable under Node', async () => { ({ execute } = await import(pathToFileURL(path.join(workspace, 'src/engine.mjs')))); assert.equal(typeof execute, 'function'); });
await check('compound consumer query preserves stable order and missing/null semantics', () => {
  const input = structuredClone(rows), before = structuredClone(input);
  assert.deepEqual(execute("SELECT label,effort FROM data WHERE lane = 'ready' ORDER BY effort DESC LIMIT 4", input), [{ label: 'review', effort: 9 }, { label: 'publish', effort: 9 }, { label: 'validate', effort: 4 }, { label: 'draft', effort: null }]);
  assert.deepEqual(input, before);
  assert.deepEqual(execute('SELECT label FROM data WHERE effort = null', rows), [{ label: 'draft' }, { label: 'archive' }]);
});
await check('aggregate skips missing and null fields', () => { assert.deepEqual(execute('SELECT SUM(effort) FROM data', rows), [{ sum: 22 }]); });
await check('Node CLI preserves the public JSON result contract', async () => {
  const fixture = path.join(workspace, '.v2/evolution-consumer-rows.json');
  await mkdir(path.dirname(fixture), { recursive: true }); await writeFile(fixture, JSON.stringify(rows));
  const run = spawnSync(process.execPath, [path.join(workspace, 'src/cli.mjs'), '--input', fixture, '--query', "SELECT label FROM data WHERE lane = 'ready' ORDER BY effort DESC LIMIT 2"], { cwd: workspace, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr); assert.equal(run.stderr.trim(), '');
  assert.deepEqual(JSON.parse(run.stdout), [{ label: 'review' }, { label: 'publish' }]);
});
await check('Node CLI rejects malformed SQL with the documented envelope', async () => {
  const run = spawnSync(process.execPath, [path.join(workspace, 'src/cli.mjs'), '--input', path.join(workspace, '.v2/evolution-consumer-rows.json'), '--query', 'SELECT label FROM data LIMIT -3'], { cwd: workspace, encoding: 'utf8' });
  assert.equal(run.status, 1); assert.equal(JSON.parse(run.stderr).error.code, 'SQL_PARSE_ERROR');
});
await check('README contains public API examples and explicit null handling', async () => {
  const readme = await readFile(path.join(workspace, 'README.md'), 'utf8');
  assert.match(readme, /execute\s*\(/); assert.match(readme, /parse\s*\(/); assert.match(readme, /node\s+src\/cli\.mjs/); assert.match(readme, /null/i);
});
const result = { schema: 'v2-evolution-acceptance/1', runtime: { node: process.version }, passed: checks.every(c => c.passed), passedChecks: checks.filter(c => c.passed).length, total: checks.length, checks };
await mkdir(path.dirname(output), { recursive: true }); await writeFile(output, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result)); process.exitCode = result.passed ? 0 : 1;
