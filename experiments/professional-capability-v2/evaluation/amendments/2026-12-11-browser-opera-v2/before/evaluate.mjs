#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const argv = process.argv.slice(2);
const options = Object.fromEntries(argv[0]?.startsWith('--') ? Array.from({ length: argv.length / 2 }, (_, i) => [argv[i * 2], argv[i * 2 + 1]]) : []);
const [caseId, artifactArg, outputArg] = argv[0]?.startsWith('--') ? [options['--case'], options['--workspace'], options['--output']] : argv;
if (!['A', 'B', 'C'].includes(caseId) || !artifactArg || !outputArg) {
  console.error('Usage: node evaluate.mjs --case A|B|C --workspace ARTIFACT_DIR --output OUTPUT_JSON');
  process.exit(2);
}
const artifact = resolve(artifactArg);
const output = resolve(outputArg);
await mkdir(dirname(output), { recursive: true });
const started = Date.now();
const checks = [];
const commands = [];
const evidence = [];
async function check(name, fn) {
  const time = Date.now();
  try { await fn(); checks.push({ name, passed: true, durationMs: Date.now() - time }); }
  catch (error) { checks.push({ name, passed: false, durationMs: Date.now() - time, error: String(error?.stack || error).slice(0, 6000) }); }
}
function command(args, options = {}) {
  const begin = Date.now();
  const r = spawnSync(process.execPath, args, { cwd: artifact, encoding: 'utf8', timeout: 15000, maxBuffer: 2 ** 20, ...options });
  commands.push({ args, exitCode: r.status, signal: r.signal, durationMs: Date.now() - begin, stdout: r.stdout, stderr: r.stderr, error: r.error?.message });
  return r;
}
function assertCode(fn, code) { assert.throws(fn, error => error?.code === code); }

async function evaluateA() {
  let parse, execute;
  await check('A01 public parser module', async () => { ({ parse } = await import(pathToFileURL(resolve(artifact, 'src/parser.mjs')))); assert.equal(typeof parse, 'function'); });
  await check('A02 public engine module', async () => { ({ execute } = await import(pathToFileURL(resolve(artifact, 'src/engine.mjs')))); assert.equal(typeof execute, 'function'); });
  const rows = [
    { id: 1, title: "O'Brien", team: 'red', score: 7, active: true },
    { id: 2, title: 'Beta', team: 'blue', score: 12, active: false },
    { id: 3, title: 'Gamma', team: 'red', score: 7, active: true },
    { id: 4, title: 'Delta', team: 'blue', score: null, active: true },
    { id: 5, title: 'Epsilon', team: 'red', active: false },
  ];
  await check('A03 exact parser contract', () => assert.deepEqual(parse('SELECT title FROM data WHERE score >= 3 ORDER BY score DESC LIMIT 2'), { select: [{ kind: 'column', name: 'title' }], table: 'data', where: [{ column: 'score', op: '>=', value: 3 }], orderBy: { column: 'score', direction: 'DESC' }, limit: 2 }));
  await check('A04 keyword whitespace semicolon handling', () => assert.deepEqual(parse(' \n select *\n FROM data ; '), { select: [{ kind: 'star' }], table: 'data', where: [], orderBy: null, limit: null }));
  await check('A05 escaped strings signed decimals and booleans', () => assert.deepEqual(parse("SELECT id FROM data WHERE title = 'O''Brien' AND score > -2.5 AND active = true").where, [{ column: 'title', op: '=', value: "O'Brien" }, { column: 'score', op: '>', value: -2.5 }, { column: 'active', op: '=', value: true }]));
  await check('A06 projection and null for absent fields', () => assert.deepEqual(execute('SELECT id,score FROM data', rows), [{ id: 1, score: 7 }, { id: 2, score: 12 }, { id: 3, score: 7 }, { id: 4, score: null }, { id: 5, score: null }]));
  await check('A07 conjunctive predicates ordering and limit', () => assert.deepEqual(execute("SELECT id,title FROM data WHERE active = true AND team != 'blue' ORDER BY score DESC LIMIT 1", rows), [{ id: 1, title: "O'Brien" }]));
  await check('A08 stable descending null-last sort', () => assert.deepEqual(execute('SELECT id FROM data ORDER BY score DESC', rows).map(x => x.id), [2, 1, 3, 4, 5]));
  await check('A09 ascending null-last sort', () => assert.deepEqual(execute('SELECT id FROM data ORDER BY score', rows).map(x => x.id), [1, 3, 2, 4, 5]));
  await check('A10 missing and explicit null comparisons', () => assert.deepEqual(execute('SELECT id FROM data WHERE score = null', rows), [{ id: 4 }, { id: 5 }]));
  await check('A11 incompatible comparison types are false', () => assert.deepEqual(execute("SELECT id FROM data WHERE score > '6'", rows), []));
  await check('A12 count filtered rows', () => assert.deepEqual(execute("SELECT COUNT(*) FROM data WHERE team = 'red'", rows), [{ count: 3 }]));
  await check('A13 sum skips null and missing', () => assert.deepEqual(execute('SELECT SUM(score) FROM data', rows), [{ sum: 26 }]));
  await check('A14 empty inputs and aggregate limit zero', () => { assert.deepEqual(execute('SELECT title FROM data', []), []); assert.deepEqual(execute('SELECT COUNT(*) FROM data', []), [{ count: 0 }]); assert.deepEqual(execute('SELECT SUM(score) FROM data', []), [{ sum: 0 }]); assert.deepEqual(execute('SELECT COUNT(*) FROM data LIMIT 0', rows), []); });
  await check('A15 exact string and numeric boundary comparisons', () => { assert.deepEqual(execute("SELECT id FROM data WHERE title = 'O''Brien'", rows), [{ id: 1 }]); assert.deepEqual(execute('SELECT id FROM data WHERE score >= 7 AND score <= 7', rows), [{ id: 1 }, { id: 3 }]); assert.deepEqual(execute('SELECT id FROM data WHERE score < 8 AND score > 6', rows), [{ id: 1 }, { id: 3 }]); });
  await check('A16 input immutability and copied star rows', () => { const input = structuredClone(rows); const before = JSON.stringify(input); const out = execute('SELECT * FROM data ORDER BY score DESC', input); assert.equal(JSON.stringify(input), before); out[0].title = 'changed'; assert.equal(JSON.stringify(input), before); });
  await check('A17 unknown column diagnostics', () => { for (const q of ['SELECT absent FROM data', 'SELECT * FROM data WHERE absent = 2', 'SELECT * FROM data ORDER BY absent', 'SELECT SUM(absent) FROM data']) assertCode(() => execute(q, rows), 'UNKNOWN_COLUMN'); });
  await check('A18 malformed SQL diagnostics', () => { for (const q of ['SELECT FROM data', 'SELECT * FROM elsewhere', 'SELECT id FROM data LIMIT -1', 'SELECT id FROM data LIMIT 1.5', "SELECT id FROM data WHERE title='bad", 'SELECT * FROM data trailing', 'SELECT id,COUNT(*) FROM data', 'SELECT COUNT(*) FROM data ORDER BY id', 'SELECT * FROM data WHERE id = 1 OR id = 2']) assertCode(() => parse(q), 'SQL_PARSE_ERROR'); });
  await check('A19 invalid row container rejected', () => { for (const bad of [null, {}, [null], [5], [['x']]]) assertCode(() => execute('SELECT * FROM data', bad), 'QUERY_TYPE_ERROR'); });
  await check('A20 aggregate and sort type errors', () => { assertCode(() => execute('SELECT SUM(score) FROM data', [{ score: 2 }, { score: '3' }]), 'QUERY_TYPE_ERROR'); assertCode(() => execute('SELECT * FROM data ORDER BY score', [{ score: 2 }, { score: '3' }]), 'QUERY_TYPE_ERROR'); });
  const temp = await mkdtemp(resolve(tmpdir(), 'intloom-v2-A-'));
  const inputFile = resolve(temp, 'rows.json');
  await writeFile(inputFile, JSON.stringify(rows));
  await check('A21 CLI end-to-end successful query', () => { const r = command(['src/cli.mjs', '--input', inputFile, '--query', 'SELECT id FROM data ORDER BY score DESC LIMIT 2']); assert.equal(r.status, 0); assert.deepEqual(JSON.parse(r.stdout), [{ id: 2 }, { id: 1 }]); });
  await check('A22 CLI schema-aware SQL error', () => { const r = command(['src/cli.mjs', '--input', inputFile, '--query', 'SELECT bad FROM data']); assert.equal(r.status, 1); assert.equal(JSON.parse(r.stderr).error.code, 'UNKNOWN_COLUMN'); });
  await check('A23 README and test command delivered', async () => { const readme = await readFile(resolve(artifact, 'README.md'), 'utf8'); assert.ok(readme.trim().length > 0); const pkg = JSON.parse(await readFile(resolve(artifact, 'package.json'), 'utf8')); assert.equal(pkg.type, 'module'); assert.ok(pkg.scripts?.test); });
}

async function evaluateB() {
  const temp = await mkdtemp(resolve(tmpdir(), 'intloom-v2-B-'));
  const store = resolve(temp, 'nested', 'issues.json');
  function invoke(request, file = store, expectedCode) {
    const r = command(['src/cli.mjs', '--store', file, '--request', typeof request === 'string' ? request : JSON.stringify(request)]);
    const value = JSON.parse(r.stdout);
    if (expectedCode) { assert.equal(r.status, 1); assert.equal(value.ok, false); assert.equal(value.error?.code, expectedCode); assert.equal(typeof value.error?.message, 'string'); return value; }
    assert.equal(r.status, 0, r.stderr || r.stdout); assert.equal(value.ok, true); return value.data;
  }
  let exported;
  await check('B01 missing store is empty', () => assert.deepEqual(invoke({ action: 'list' }), []));
  await check('B02 create issue defaults trimmed title and ID', () => assert.deepEqual(invoke({ action: 'add', title: '  Parser core  ', priority: 'high' }), { id: 'I0001', title: 'Parser core', status: 'open', priority: 'high', dependsOn: [] }));
  await check('B03 dependency and restart persistence', () => { assert.equal(invoke({ action: 'add', title: 'CLI integration', dependsOn: ['I0001'] }).id, 'I0002'); const issues = invoke({ action: 'list' }); assert.equal(issues.length, 2); assert.equal(issues[1].blocked, true); assert.equal(issues[0].blocked, false); });
  await check('B04 conjunctive case-insensitive filters', () => { assert.equal(invoke({ action: 'list', query: 'PARSER', priority: 'high', status: 'open' })[0].id, 'I0001'); assert.deepEqual(invoke({ action: 'list', query: 'parser', priority: 'low' }), []); });
  await check('B05 blocked completion rejected', () => invoke({ action: 'update', id: 'I0002', changes: { status: 'done' } }, store, 'BLOCKED'));
  await check('B06 status updates unblock dependency', () => { assert.equal(invoke({ action: 'update', id: 'I0001', changes: { status: 'in_progress' } }).status, 'in_progress'); invoke({ action: 'update', id: 'I0001', changes: { status: 'done' } }); assert.equal(invoke({ action: 'list' })[1].blocked, false); invoke({ action: 'update', id: 'I0002', changes: { status: 'done' } }); });
  await check('B07 completed dependent protects invariant', () => invoke({ action: 'update', id: 'I0001', changes: { status: 'open' } }, store, 'BLOCKED'));
  await check('B08 referenced deletion rejected', () => invoke({ action: 'delete', id: 'I0001' }, store, 'REFERENCED'));
  await check('B09 editable title priority and status', () => { const updated = invoke({ action: 'update', id: 'I0002', changes: { title: '  CLI release  ', priority: 'low', status: 'open' } }); assert.equal(updated.title, 'CLI release'); assert.equal(updated.priority, 'low'); });
  await check('B10 cycles rejected across graph', () => invoke({ action: 'update', id: 'I0001', changes: { dependsOn: ['I0002'], status: 'open' } }, store, 'DEPENDENCY_CYCLE'));
  await check('B11 self dependencies rejected', () => invoke({ action: 'update', id: 'I0001', changes: { dependsOn: ['I0001'] } }, store, 'DEPENDENCY_CYCLE'));
  await check('B12 unknown dependencies and targets rejected', () => { invoke({ action: 'add', title: 'Bad reference', dependsOn: ['I9999'] }, store, 'NOT_FOUND'); invoke({ action: 'update', id: 'I9999', changes: { title: 'x' } }, store, 'NOT_FOUND'); });
  await check('B13 invalid title priority status duplicate dependencies', () => { invoke({ action: 'add', title: ' ' }, store, 'INVALID_INPUT'); invoke({ action: 'add', title: 'x'.repeat(121) }, store, 'INVALID_INPUT'); invoke({ action: 'add', title: 'X', priority: 'urgent' }, store, 'INVALID_INPUT'); invoke({ action: 'update', id: 'I0001', changes: { status: 'closed' } }, store, 'INVALID_INPUT'); invoke({ action: 'add', title: 'X', dependsOn: ['I0001', 'I0001'] }, store, 'INVALID_INPUT'); });
  await check('B14 malformed JSON and action rejected', () => { invoke('{broken', store, 'INVALID_INPUT'); invoke({ action: 'destroy' }, store, 'INVALID_INPUT'); });
  await check('B15 rejected changes do not damage state', () => { const data = invoke({ action: 'list' }); assert.equal(data.length, 2); assert.equal(data[0].title, 'Parser core'); assert.equal(data[0].status, 'done'); assert.deepEqual(data[0].dependsOn, []); });
  await check('B16 deletion and no ID reuse', () => { assert.deepEqual(invoke({ action: 'delete', id: 'I0002' }), { deleted: 'I0002' }); assert.equal(invoke({ action: 'add', title: 'Regression suite', priority: 'high' }).id, 'I0003'); });
  await check('B17 export structure and core fields', () => { exported = invoke({ action: 'export' }); assert.equal(exported.version, 1); assert.equal(exported.nextId, 4); assert.equal(exported.issues.length, 2); assert.equal('blocked' in exported.issues[0], false); });
  const secondStore = resolve(temp, 'second.json');
  await check('B18 fresh consumer import roundtrip and counter', () => { assert.deepEqual(invoke({ action: 'import', data: exported }, secondStore), { imported: 2 }); assert.deepEqual(invoke({ action: 'export' }, secondStore), exported); assert.equal(invoke({ action: 'add', title: 'Next work' }, secondStore).id, 'I0004'); });
  await check('B19 import validates complete data atomically', () => { const before = invoke({ action: 'export' }); for (const bad of [{ version: 2, nextId: 4, issues: [] }, { ...exported, nextId: 1 }, { ...exported, issues: [...exported.issues, exported.issues[0]] }, { ...exported, issues: [{ ...exported.issues[0], priority: 'urgent' }] }]) { invoke({ action: 'import', data: bad }, store, 'INVALID_INPUT'); assert.deepEqual(invoke({ action: 'export' }), before); } });
  await check('B20 import missing dependency rejected', () => { const bad = structuredClone(exported); bad.issues[0].dependsOn = ['I9999']; invoke({ action: 'import', data: bad }, store, 'NOT_FOUND'); });
  await check('B21 import cycle rejected', () => { const bad = structuredClone(exported); bad.issues[0].status = 'open'; bad.issues[0].dependsOn = ['I0003']; bad.issues[1].dependsOn = ['I0001']; invoke({ action: 'import', data: bad }, store, 'DEPENDENCY_CYCLE'); });
  await check('B22 import completed dependency invariant', () => { const bad = structuredClone(exported); bad.issues[0].dependsOn = ['I0003']; invoke({ action: 'import', data: bad }, store, 'BLOCKED'); });
  await check('B23 corrupt store preserved', async () => { const corrupt = resolve(temp, 'corrupt.json'); await writeFile(corrupt, '{malformed'); invoke({ action: 'add', title: 'Do not overwrite' }, corrupt, 'CORRUPT_STORE'); assert.equal(await readFile(corrupt, 'utf8'), '{malformed'); });
  await check('B24 README and test command delivered', async () => { assert.ok((await readFile(resolve(artifact, 'README.md'), 'utf8')).trim().length > 0); const pkg = JSON.parse(await readFile(resolve(artifact, 'package.json'), 'utf8')); assert.equal(pkg.type, 'module'); assert.ok(pkg.scripts?.test); });
}

function csvParse(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) { const c = text[i]; if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; } else if (c === '"') quoted = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; } else cell += c; }
  if (cell || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); } return rows;
}
async function evaluateC() {
  const { chromium } = await import('playwright-core');
  const server = createServer(async (req, res) => { try { const file = resolve(artifact, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname === '/' ? '/index.html' : new URL(req.url, 'http://localhost').pathname)); if (file !== artifact && !file.startsWith(artifact + sep)) throw Error('outside root'); const body = await readFile(file); res.writeHead(200, { 'content-type': ({ '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/vnd.microsoft.icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' })[extname(file).toLowerCase()] || 'application/octet-stream' }); res.end(body); } catch { res.writeHead(404); res.end('not found'); } });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.V2_BROWSER_PATH || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
    page.setDefaultTimeout(4500);
    const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
    const root = `http://127.0.0.1:${server.address().port}`;
    const el = id => page.getByTestId(id);
    const cards = () => el('task-card');
    const card = title => cards().filter({ has: page.getByTestId('task-title').filter({ hasText: title }) });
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
    async function add(title, assignee, estimate, status = 'planned', week = '2026-W50') { await el('title-input').fill(title); await el('assignee-input').selectOption(assignee); await el('week-input').fill(week); await el('estimate-input').fill(String(estimate)); await el('status-input').selectOption(status); await clickPersistent(el('save-task')); await expectUI(async () => { if (!await el('save-task').isEnabled()) throw new Error('Save operation is still pending'); if (await el('view-week').inputValue() === week && await card(title).count() !== 1) throw new Error('Created task has not rendered'); }); }
    async function edit(title) { await card(title).getByTestId('edit-task').click(); await expectUI(async () => { if (await el('title-input').inputValue() !== title) throw new Error('Edit form has not loaded the selected task'); }); }
    async function clearFilters() { await el('clear-filters').click(); await expectUI(async () => { if (await el('search-input').inputValue() !== '' || await el('filter-assignee').inputValue() !== 'all' || await el('filter-status').inputValue() !== 'all' || await cards().count() !== 4) throw new Error('Cleared filters have not rendered the original four selected-week tasks'); }); }
    async function load(person, expected, overloaded) { const capacity = el(`capacity-${person}`); await expectUI(async () => { assert.equal(Number(await capacity.getAttribute('data-load')), expected); assert.equal(await capacity.getAttribute('data-overloaded'), String(overloaded)); assert.ok((await capacity.innerText()).includes(String(expected))); }); }
    await check('C01 application loads with clean empty state', async () => { await page.goto(root); await el('task-form').waitFor(); await expectUI(async () => { assert.equal(await cards().count(), 0); assert.equal(await el('view-week').inputValue(), '2026-W50'); assert.equal(Number(await el('team-capacity').getAttribute('data-capacity')), 60); }); });
    await check('C02 create tasks with preserved fields', async () => { await add('Editorial, "Alpha"', 'Alex', 18); await add('API handoff', 'Alex', 10, 'active'); await add('Research review', 'Mei', 8); await add('Completed audit', 'Sam', 6, 'done'); await expectUI(async () => { assert.equal(await cards().count(), 4); assert.ok((await card('Editorial, "Alpha"').innerText()).includes('18')); }); });
    await check('C03 capacity and overload based on unfinished tasks', async () => { await load('Alex', 28, true); await load('Mei', 8, false); await load('Sam', 0, false); await expectUI(async () => assert.equal(Number(await el('team-capacity').getAttribute('data-load')), 36)); });
    const desktop = output.replace(/\.json$/, '') + '-desktop.png';
    await page.screenshot({ path: desktop, fullPage: true }); evidence.push({ type: 'desktop-screenshot', path: desktop });
    await check('C04 other week does not affect visible list or capacity', async () => { await add('Future research', 'Alex', 5, 'planned', '2026-W51'); await expectUI(async () => assert.equal(await cards().count(), 4)); await load('Alex', 28, true); });
    await check('C05 title search is case insensitive', async () => { await el('search-input').fill('EDITORIAL'); await expectUI(async () => { assert.equal(await cards().count(), 1); assert.ok((await cards().innerText()).includes('Editorial')); }); await load('Alex', 28, true); });
    await check('C06 conjunctive filters and reset', async () => { await el('filter-assignee').selectOption('Mei'); await expectUI(async () => assert.equal(await cards().count(), 0)); await clearFilters(); await el('filter-status').selectOption('active'); await expectUI(async () => assert.equal(await cards().count(), 1)); await clearFilters(); await expectUI(async () => assert.equal(await cards().count(), 4)); });
    await check('C07 edit task estimate and preserve identity', async () => { const before = await card('Editorial, "Alpha"').getAttribute('data-task-id'); await edit('Editorial, "Alpha"'); await el('estimate-input').fill('20'); await clickPersistent(el('save-task')); await expectUI(async () => assert.equal(await card('Editorial, "Alpha"').getAttribute('data-task-id'), before)); await load('Alex', 30, true); });
    await check('C08 cancel edit without saving', async () => { await edit('Research review'); await el('title-input').fill('Should never persist'); await el('cancel-edit').click(); await expectUI(async () => { assert.equal(await card('Research review').count(), 1); assert.equal(await card('Should never persist').count(), 0); }); });
    await check('C09 completing task releases capacity', async () => { await edit('API handoff'); await el('status-input').selectOption('done'); await clickPersistent(el('save-task')); await load('Alex', 20, false); });
    await check('C10 reload preserves task changes', async () => { await page.reload(); await el('task-form').waitFor(); await expectUI(async () => assert.equal(await cards().count(), 4)); await load('Alex', 20, false); await expectUI(async () => assert.ok((await card('API handoff').getByTestId('task-status').innerText()).toLowerCase().includes('done'))); });
    await check('C11 CSV export covers week independent of display filters and escapes values', async () => { await el('filter-assignee').selectOption('Mei'); const downloadPromise = page.waitForEvent('download'); await el('export-csv').click(); const download = await downloadPromise; assert.ok(download.suggestedFilename().endsWith('.csv')); const csvPath = output.replace(/\.json$/, '') + '-export.csv'; await download.saveAs(csvPath); const data = csvParse(await readFile(csvPath, 'utf8')); assert.deepEqual(data[0], ['id', 'title', 'assignee', 'week', 'estimate', 'status']); assert.equal(data.length, 5); assert.ok(data.slice(1).some(r => r[1] === 'Editorial, "Alpha"')); assert.ok(data.slice(1).every(r => r[3] === '2026-W50')); evidence.push({ type: 'csv-download', path: csvPath }); await clearFilters(); });
    await check('C12 deleting task updates capacity and persists', async () => { await clickPersistent(card('Editorial, "Alpha"').getByTestId('delete-task')); await expectUI(async () => assert.equal(await cards().count(), 3)); await load('Alex', 0, false); await page.reload(); await el('task-form').waitFor(); await expectUI(async () => assert.equal(await cards().count(), 3)); });
    await check('C13 week switching reveals preserved tasks', async () => { await el('view-week').fill('2026-W51'); await el('view-week').dispatchEvent('change'); await expectUI(async () => { assert.equal(await cards().count(), 1); assert.equal(await card('Future research').count(), 1); }); await load('Alex', 5, false); await el('view-week').fill('2026-W50'); await el('view-week').dispatchEvent('change'); await expectUI(async () => { if (await cards().count() !== 3) throw new Error('Original week has not restored its three persisted tasks'); }); });
    await check('C14 invalid form prevented with visible error', async () => { const before = await cards().count(); await el('title-input').fill('   '); await el('estimate-input').fill('2'); await el('save-task').click(); await expectUI(async () => { assert.equal(await cards().count(), before); assert.ok(await el('validation-error').isVisible()); }); });
    await check('C15 invalid estimate prevented', async () => { const before = await cards().count(); await el('title-input').fill('Invalid estimate'); await el('estimate-input').fill('-1'); await el('save-task').click(); await expectUI(async () => assert.equal(await cards().count(), before)); });
    await check('C16 semantic labels and keyboard navigation', async () => { for (const id of ['title-input', 'assignee-input', 'week-input', 'estimate-input', 'status-input', 'view-week', 'search-input', 'filter-assignee', 'filter-status']) { assert.ok(await el(id).evaluate(node => Boolean(node.labels?.length || node.getAttribute('aria-label') || node.getAttribute('aria-labelledby'))), `${id} lacks accessible label`); } await el('title-input').focus(); await page.keyboard.press('Tab'); assert.ok(await page.evaluate(() => document.activeElement && document.activeElement.tagName !== 'BODY')); });
    await check('C17 responsive mobile layout and controls', async () => { await page.setViewportSize({ width: 390, height: 844 }); await expectUI(async () => { assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)); assert.ok(await el('title-input').isVisible()); assert.ok(await el('save-task').isVisible()); }); const mobile = output.replace(/\.json$/, '') + '-mobile.png'; await page.screenshot({ path: mobile, fullPage: true }); evidence.push({ type: 'mobile-screenshot', path: mobile }); });
    await check('C18 no uncaught browser exceptions', () => assert.deepEqual(errors, []));
    await check('C19 product README and test command delivered', async () => { assert.ok((await readFile(resolve(artifact, 'README.md'), 'utf8')).trim().length > 0); const pkg = JSON.parse(await readFile(resolve(artifact, 'package.json'), 'utf8')); assert.equal(pkg.type, 'module'); assert.ok(pkg.scripts?.test); });
    evidence.push({ type: 'browser', engine: 'Chromium via Playwright', executable: process.env.V2_BROWSER_PATH || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', version: browser.version(), pageErrors: errors });
  } finally { await browser?.close(); await new Promise(done => server.close(done)); }
}

try { await ({ A: evaluateA, B: evaluateB, C: evaluateC })[caseId](); }
catch (error) { checks.push({ name: 'evaluation-environment-or-uncaught-error', passed: false, error: String(error?.stack || error) }); }
const result = { schema: 'intloom-professional-capability-v2-evaluation/1', caseId, case_id: caseId, executionType: 'independent-deterministic-functional-evaluation', artifact, generatedAt: new Date().toISOString(), durationMs: Date.now() - started, passed: checks.length > 0 && checks.every(c => c.passed), passedChecks: checks.filter(c => c.passed).length, totalChecks: checks.length, total: checks.length, failed: checks.filter(c => !c.passed).length, checks, subprocessInvocations: commands.length, commands, evidence, screenshots: evidence.filter(e => e.type.endsWith('-screenshot')).map(e => e.path), subjectiveEvaluation: null };
await writeFile(output, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ caseId, passed: result.passed, passedChecks: result.passedChecks, totalChecks: result.totalChecks, durationMs: result.durationMs, output }));
process.exitCode = result.passed ? 0 : 1;
