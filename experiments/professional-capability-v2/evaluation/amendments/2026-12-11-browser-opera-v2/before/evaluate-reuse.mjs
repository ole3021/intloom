#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';

const { values } = parseArgs({ options: { case: { type: 'string' }, workspace: { type: 'string' }, output: { type: 'string' }, 'skip-baseline': { type: 'boolean', default: false } } });
if (!['A', 'B', 'C'].includes(values.case) || !values.workspace || !values.output) { console.error('Usage: node evaluate-reuse.mjs --case A|B|C --workspace ABS --output ABS [--skip-baseline]'); process.exit(2); }
const caseId = values.case;
const artifact = resolve(values.workspace);
const output = resolve(values.output);
const own = dirname(fileURLToPath(import.meta.url));
const began = Date.now();
await mkdir(dirname(output), { recursive: true });
const checks = [], commands = [], evidence = [];
async function check(name, fn) { const at = Date.now(); try { await fn(); checks.push({ name, passed: true, durationMs: Date.now() - at }); } catch (error) { checks.push({ name, passed: false, durationMs: Date.now() - at, error: String(error?.stack || error).slice(0, 6000) }); } }
function command(args) { const at = Date.now(); const r = spawnSync(process.execPath, args, { cwd: artifact, encoding: 'utf8', timeout: 15000, maxBuffer: 2 ** 20 }); commands.push({ args, exitCode: r.status, signal: r.signal, stdout: r.stdout, stderr: r.stderr, durationMs: Date.now() - at, error: r.error?.message }); return r; }
let baseline = null;
if (!values['skip-baseline']) {
  const baselinePath = output.replace(/\.json$/, '') + '-baseline.json';
  const at = Date.now();
  const r = spawnSync(process.execPath, [resolve(own, 'evaluate.mjs'), '--case', caseId, '--workspace', artifact, '--output', baselinePath], { cwd: own, encoding: 'utf8', maxBuffer: 2 ** 20 });
  try { baseline = { ...JSON.parse(await readFile(baselinePath, 'utf8')), evaluatorExitCode: r.status, path: baselinePath }; }
  catch (error) { baseline = { passed: false, passedChecks: 0, total: 1, failed: 1, checks: [{ name: 'baseline-evaluator-error', passed: false, error: String(error) }], evaluatorExitCode: r.status, stderr: r.stderr, durationMs: Date.now() - at }; }
}

async function evaluateA() {
  const temp = await mkdtemp(resolve(tmpdir(), 'intloom-v2-reuse-A-'));
  const basic = resolve(temp, 'inventory.csv');
  const quoted = resolve(temp, 'quoted.csv');
  const legacy = resolve(temp, 'legacy.json');
  await writeFile(basic, 'warehouse,sku,stock,note,active\nWest,A01,0012,,true\nEast,B02,2,"",false\n');
  await writeFile(quoted, 'warehouse,sku,stock,note\r\n"North, East","X""1",12,"line one\r\nline two"\r\nWest,Z2,3,plain\r\nSouth,Q3,02,"  spaced  "\r\n');
  await writeFile(legacy, JSON.stringify([{ sku: 'A01', stock: 12, active: true }, { sku: 'B02', stock: 2, active: false }]));
  function query(file, sql, csv = true) { const r = command(['src/cli.mjs', '--input', file, '--query', sql, ...(csv ? ['--format', 'csv'] : [])]); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); }
  await check('RA01 CSV strings null cells and leading zeros', () => assert.deepEqual(query(basic, 'SELECT * FROM data'), [{ warehouse: 'West', sku: 'A01', stock: '0012', note: null, active: 'true' }, { warehouse: 'East', sku: 'B02', stock: '2', note: null, active: 'false' }]));
  await check('RA02 RFC4180 commas quotes embedded CRLF and whitespace', () => { const rows = query(quoted, 'SELECT warehouse,sku,note FROM data'); assert.deepEqual(rows[0], { warehouse: 'North, East', sku: 'X"1', note: 'line one\r\nline two' }); assert.equal(rows[2].note, '  spaced  '); });
  await check('RA03 multi-column query over parsed CSV', () => assert.deepEqual(query(quoted, "SELECT sku,stock FROM data WHERE warehouse = 'North, East' AND stock >= '12'"), [{ sku: 'X"1', stock: '12' }]));
  await check('RA04 CSV retains lexical comparison and ordering', () => { assert.deepEqual(query(quoted, 'SELECT sku FROM data ORDER BY stock ASC'), [{ sku: 'Q3' }, { sku: 'X"1' }, { sku: 'Z2' }]); assert.deepEqual(query(quoted, "SELECT stock FROM data WHERE stock > '1' ORDER BY stock DESC LIMIT 1"), [{ stock: '3' }]); });
  await check('RA05 JSON compatibility and consumable inventory example', async () => { assert.deepEqual(query(legacy, 'SELECT sku,stock,active FROM data WHERE stock > 10', false), [{ sku: 'A01', stock: 12, active: true }]); const example = resolve(artifact, 'examples/inventory.csv'); assert.ok((await readFile(example, 'utf8')).trim().length > 0); assert.ok(query(example, 'SELECT warehouse,sku,stock,note FROM data').length > 0); });
  await check('RA06 malformed CSV rejected with stable error envelope', async () => { for (const [name, content] of [['unclosed', 'sku,note\nA01,"unclosed\n'], ['width', 'sku,note\nA01,ok,extra\n']]) { const file = resolve(temp, `${name}.csv`); await writeFile(file, content); const r = command(['src/cli.mjs', '--input', file, '--query', 'SELECT * FROM data', '--format', 'csv']); assert.equal(r.status, 1); assert.equal(JSON.parse(r.stderr).error.code, 'QUERY_TYPE_ERROR'); } });
}

async function evaluateB() {
  const temp = await mkdtemp(resolve(tmpdir(), 'intloom-v2-reuse-B-'));
  const store = resolve(temp, 'issues.json');
  function invoke(request, file = store) { const r = command(['src/cli.mjs', '--store', file, '--request', JSON.stringify(request)]); assert.equal(r.status, 0, r.stderr || r.stdout); const value = JSON.parse(r.stdout); assert.equal(value.ok, true); return value.data; }
  const issue = (id, title, status, priority, dependsOn = []) => ({ id, title, status, priority, dependsOn });
  const fixture = { version: 1, nextId: 7, issues: [issue('I0001', 'Freeze release candidate', 'open', 'normal'), issue('I0002', 'Approve release', 'open', 'high', ['I0001']), issue('I0003', 'Audit changelog', 'open', 'high'), issue('I0004', 'Prepare notes', 'in_progress', 'low'), issue('I0005', 'Verify signing', 'done', 'high'), issue('I0006', 'Check dependencies', 'in_progress', 'normal')] };
  await check('RB01 ready on missing store is empty', () => assert.deepEqual(invoke({ action: 'ready' }), []));
  await check('RB02 ready excludes done and blocked and sorts priority then ID', () => { invoke({ action: 'import', data: fixture }); const ready = invoke({ action: 'ready' }); assert.deepEqual(ready.map(x => x.id), ['I0003', 'I0001', 'I0006', 'I0004']); for (const item of ready) assert.deepEqual(item, { ...fixture.issues.find(x => x.id === item.id), blocked: false }); });
  await check('RB03 separate process completion changes readiness', () => { invoke({ action: 'update', id: 'I0001', changes: { status: 'done' } }); const ready = invoke({ action: 'ready' }); assert.deepEqual(ready.map(x => x.id), ['I0002', 'I0003', 'I0006', 'I0004']); assert.ok(ready.every(x => x.status !== 'done' && x.blocked === false)); });
  await check('RB04 ready is read-only and release example is consumable', async () => { const before = invoke({ action: 'export' }); invoke({ action: 'ready' }); invoke({ action: 'ready' }); assert.deepEqual(invoke({ action: 'export' }), before); const example = JSON.parse(await readFile(resolve(artifact, 'examples/release-plan.json'), 'utf8')); assert.ok(example.issues.length >= 6); assert.ok(example.issues.some(x => x.dependsOn.length > 0)); const other = resolve(temp, 'example.json'); const receipt = invoke({ action: 'import', data: example }, other); assert.equal(receipt.imported, example.issues.length); assert.ok(Array.isArray(invoke({ action: 'ready' }, other))); });
}

async function evaluateC() {
  const { chromium } = await import('playwright-core');
  const server = createServer(async (req, res) => { try { let route = new URL(req.url, 'http://localhost').pathname; if (route === '/') route = '/index.html'; const file = resolve(artifact, '.' + decodeURIComponent(route)); if (!file.startsWith(artifact + sep)) throw Error('outside root'); const body = await readFile(file); res.writeHead(200, { 'content-type': ({ '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/vnd.microsoft.icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' })[extname(file).toLowerCase()] || 'application/octet-stream' }); res.end(body); } catch { res.writeHead(404); res.end('not found'); } });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.V2_BROWSER_PATH || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }); page.setDefaultTimeout(4000);
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    const el = id => page.getByTestId(id);
    async function expectUI(assertion) {
      const deadline = Date.now() + 5000; let lastError;
      while (Date.now() < deadline) {
        let timer;
        try { return await Promise.race([assertion(), new Promise((_, reject) => { timer = setTimeout(() => reject(lastError ?? new Error('UI postcondition did not settle within 5000 ms')), Math.max(1, deadline - Date.now())); })]); }
        catch (error) { lastError = error; }
        finally { clearTimeout(timer); }
        if (Date.now() < deadline) await new Promise(done => setTimeout(done, Math.min(25, deadline - Date.now())));
      }
      throw lastError ?? new Error('UI postcondition did not settle within 5000 ms');
    }
    const storageSnapshot = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort(([a], [b]) => a.localeCompare(b))));
    async function clickPersistent(control) {
      const before = await storageSnapshot(); await control.click();
      await expectUI(async () => { if (await storageSnapshot() === before) throw new Error('Expected the requested persistent mutation to change localStorage'); });
    }
    async function selectWeek(week) { await el('view-week').fill(week); await el('view-week').dispatchEvent('change'); }
    async function add(title, assignee, estimate, status, week) { await el('title-input').fill(title); await el('assignee-input').selectOption(assignee); await el('week-input').fill(week); await el('estimate-input').fill(String(estimate)); await el('status-input').selectOption(status); await clickPersistent(el('save-task')); await expectUI(async () => { if (!await el('save-task').isEnabled()) throw new Error('Save operation is still pending'); if (await el('view-week').inputValue() === week && !(await snapshot()).some(task => task.title === title)) throw new Error('Created task has not rendered'); }); }
    async function snapshot() { return page.getByTestId('task-card').evaluateAll(nodes => nodes.map(node => ({ id: node.getAttribute('data-task-id'), title: node.querySelector('[data-testid="task-title"]').textContent.trim(), estimate: node.querySelector('[data-testid="task-estimate"]').textContent.trim(), assignee: node.querySelector('[data-testid="task-assignee"]').textContent.trim(), status: node.querySelector('[data-testid="task-status"]').textContent.trim() })).sort((a, b) => a.title.localeCompare(b.title))); }
    let source, targetBefore, duplicated;
    await check('RC01 duplicate all source tasks despite filters and retain target tasks', async () => {
      await add('Investigate archives', 'Alex', 5, 'done', '2026-W50'); await add('Interview planning', 'Mei', 3, 'active', '2026-W50'); await add('Existing target assignment', 'Sam', 2, 'done', '2026-W51');
      await selectWeek('2026-W51'); targetBefore = await expectUI(async () => { const rows = await snapshot(); if (rows.length !== 1 || rows[0].title !== 'Existing target assignment') throw new Error('Target-week task has not rendered'); return rows; }); await selectWeek('2026-W50'); source = await expectUI(async () => { const rows = await snapshot(); if (rows.length !== 2) throw new Error('Source-week tasks have not rendered'); return rows; }); assert.equal(source.length, 2);
      await el('search-input').fill('hidden by search'); await el('filter-assignee').selectOption('Sam'); await el('filter-status').selectOption('done');
      await expectUI(async () => assert.equal(await page.getByTestId('task-card').count(), 0)); assert.ok(await el('duplicate-week').isVisible()); assert.equal(await el('duplicate-week').evaluate(node => node.tagName), 'BUTTON');
      await clickPersistent(el('duplicate-week')); await expectUI(async () => { assert.equal(await el('view-week').inputValue(), '2026-W51'); assert.equal(await el('search-input').inputValue(), ''); assert.equal(await el('filter-assignee').inputValue(), 'all'); assert.equal(await el('filter-status').inputValue(), 'all'); });
      duplicated = await expectUI(async () => { const rows = await snapshot(); if (rows.length !== 3) throw new Error('Duplicated week has not rendered all three tasks'); return rows; }); assert.equal(duplicated.length, 3); assert.deepEqual(duplicated.find(x => x.id === targetBefore[0].id), targetBefore[0]);
    });
    await check('RC02 copies get fresh IDs and planned status while source is untouched', async () => {
      assert.ok(source && duplicated); const oldIds = new Set([...source, ...targetBefore].map(x => x.id));
      for (const original of source) { const copied = duplicated.find(x => x.title === original.title); assert.ok(copied); assert.ok(!oldIds.has(copied.id)); assert.equal(copied.assignee, original.assignee); assert.equal(copied.estimate, original.estimate); assert.ok(copied.status.toLowerCase().includes('planned')); }
      assert.equal(new Set(duplicated.map(x => x.id)).size, 3); await selectWeek('2026-W50'); await expectUI(async () => assert.deepEqual(await snapshot(), source)); await selectWeek('2026-W51'); await expectUI(async () => { assert.equal(Number(await el('capacity-Alex').getAttribute('data-load')), 5); assert.equal(Number(await el('capacity-Mei').getAttribute('data-load')), 3); });
    });
    await check('RC03 duplication persists through reload and repeated click advances', async () => {
      await page.reload(); await selectWeek('2026-W51'); await expectUI(async () => assert.deepEqual(await snapshot(), duplicated)); await clickPersistent(el('duplicate-week')); await expectUI(async () => assert.equal(await el('view-week').inputValue(), '2026-W52')); const ids = new Set([...source, ...duplicated].map(x => x.id)); const second = await expectUI(async () => { const rows = await snapshot(); if (rows.length !== 3 || !rows.every(x => !ids.has(x.id) && x.status.toLowerCase().includes('planned'))) throw new Error('Repeated duplication has not rendered fresh planned tasks'); return rows; }); assert.equal(second.length, 3); assert.ok(second.every(x => !ids.has(x.id) && x.status.toLowerCase().includes('planned'))); await page.reload(); await selectWeek('2026-W52'); await expectUI(async () => assert.deepEqual(await snapshot(), second));
    });
    await check('RC04 ISO year rollover and empty-week duplication preserve data', async () => {
      await add('Year-end editorial review', 'Alex', 4, 'active', '2026-W53'); await selectWeek('2026-W53'); const yearEnd = await expectUI(async () => { const rows = await snapshot(); if (rows.length !== 1 || rows[0].title !== 'Year-end editorial review') throw new Error('Year-end task has not rendered'); return rows; }); assert.equal(yearEnd.length, 1); await clickPersistent(el('duplicate-week')); await expectUI(async () => assert.equal(await el('view-week').inputValue(), '2027-W01')); const nextYear = await expectUI(async () => { const rows = await snapshot(); if (rows.length !== 1 || rows[0].id === yearEnd[0].id) throw new Error('Next ISO year copy has not rendered'); return rows; }); assert.equal(nextYear.length, 1); assert.equal(nextYear[0].title, yearEnd[0].title); assert.notEqual(nextYear[0].id, yearEnd[0].id); await selectWeek('2027-W03'); await expectUI(async () => assert.equal((await snapshot()).length, 0)); await el('duplicate-week').click(); await expectUI(async () => { assert.equal(await el('view-week').inputValue(), '2027-W04'); assert.equal((await snapshot()).length, 0); }); await selectWeek('2026-W50'); await expectUI(async () => assert.deepEqual(await snapshot(), source));
    });
    const screenshot = output.replace(/\.json$/, '') + '-reuse-desktop.png'; await page.screenshot({ path: screenshot, fullPage: true }); evidence.push({ type: 'browser-screenshot', path: screenshot, browserVersion: browser.version() });
  } finally { await browser?.close(); await new Promise(done => server.close(done)); }
}

try { await ({ A: evaluateA, B: evaluateB, C: evaluateC })[caseId](); } catch (error) { checks.push({ name: 'reuse-evaluation-environment-or-uncaught-error', passed: false, error: String(error?.stack || error) }); }
const incrementalPassed = checks.filter(x => x.passed).length;
const baselineChecks = baseline?.checks ?? [];
const all = [...baselineChecks.map(x => ({ ...x, scope: 'frozen-baseline' })), ...checks.map(x => ({ ...x, scope: 'reuse-increment' }))];
const passed = checks.length > 0 && checks.every(x => x.passed) && (values['skip-baseline'] || (baseline?.passed === true && baseline.evaluatorExitCode === 0));
const result = { schema: 'intloom-professional-capability-v2-reuse-evaluation/1', case_id: caseId, caseId, executionType: 'independent-deterministic-reuse-evaluation', artifact, generatedAt: new Date().toISOString(), durationMs: Date.now() - began, passed, passedChecks: all.filter(x => x.passed).length, total: all.length, totalChecks: all.length, failed: all.filter(x => !x.passed).length, baselineSkipped: values['skip-baseline'], baseline: baseline ? { path: baseline.path, passed: baseline.passed, passedChecks: baseline.passedChecks, total: baseline.total, failed: baseline.failed, evaluatorExitCode: baseline.evaluatorExitCode } : null, incremental: { passed: incrementalPassed === checks.length && checks.length > 0, passedChecks: incrementalPassed, total: checks.length, failed: checks.length - incrementalPassed }, checks: all, commands, subprocessInvocations: commands.length, evidence, screenshots: [...(baseline?.screenshots ?? []), ...evidence.filter(e => e.type === 'browser-screenshot').map(e => e.path)], subjectiveEvaluation: null };
await writeFile(output, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ case_id: caseId, passed, passedChecks: result.passedChecks, total: result.total, baselineSkipped: result.baselineSkipped, output }));
process.exitCode = passed ? 0 : 1;
