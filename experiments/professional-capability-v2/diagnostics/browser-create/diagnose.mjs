import { chromium } from '../../evaluation/node_modules/playwright-core/index.mjs';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, readdir, mkdtemp, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const output = path.dirname(fileURLToPath(import.meta.url));
const base = path.resolve(output, '../..');
const browserPath = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
const phase = process.argv[2] ?? 'fixture';
const json = (name, value) => writeFile(path.join(output, name), JSON.stringify(value, null, 2));
const fixture = `<!doctype html><meta charset="utf-8"><title>Isolated browser creation fixture</title>
<style>body{font:18px system-ui;padding:40px}label{display:block;margin:16px}input,select,button{font:inherit}pre{white-space:pre-wrap}</style>
<h1>Independent creation fixture</h1><form id="task-form" data-testid="task-form">
<label>Title <input name="title" data-testid="title-input" required></label>
<label>Assignee <select name="assignee" data-testid="assignee-input"><option>Alex</option><option>Mei</option></select></label>
<label>Week <input type="week" name="week" data-testid="week-input" required value="2026-W50"></label>
<label>Estimate <input type="number" name="estimate" data-testid="estimate-input" required min="0" max="80" step="any"></label>
<label>Status <select name="status" data-testid="status-input"><option value="planned">Planned</option><option value="active">Active</option></select></label>
<button data-testid="save-task">Add task</button></form><div data-testid="capacity-Alex" data-load="0" data-overloaded="false">0h</div><div id="tasks"></div><pre id="details"></pre>
<script type="module">
window.fixtureReady=true;
const show=()=>{const tasks=JSON.parse(localStorage.getItem('fixture-tasks')??'[]');document.querySelector('#tasks').innerHTML=tasks.map(t=>'<article data-testid="task-card">'+t.title+'</article>').join('');const load=tasks.reduce((n,t)=>n+Number(t.estimate),0);const capacity=document.querySelector('[data-testid="capacity-Alex"]');capacity.dataset.load=load;capacity.dataset.overloaded=load>20;capacity.textContent=load+'h';};
show();
document.querySelector('form').addEventListener('submit',async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target));document.querySelector('#details').textContent=JSON.stringify(data);const save=()=>{localStorage.setItem('fixture-tasks',JSON.stringify([data]));show()};if(location.search.includes('locks'))await navigator.locks.request('independent-fixture',save);else save();});
</script>`;

async function serve(folder) {
  const server = createServer(async (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
    const file = path.resolve(folder, relative);
    if (!file.startsWith(folder + path.sep)) return res.writeHead(403).end();
    try {
      const data = await readFile(file);
      res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' })[path.extname(file)] ?? 'application/octet-stream');
      res.end(data);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => server.close(resolve)) };
}

async function snapshot(page) {
  return page.evaluate(() => {
    let storage, storageError;
    try { storage = Object.fromEntries(Object.keys(localStorage).map(key => [key, localStorage.getItem(key)])); } catch (e) { storageError = String(e); }
    return {
      at: performance.now(), readyState: document.readyState, fixtureReady: window.fixtureReady ?? null,
      secureContext: isSecureContext, locksAvailable: !!navigator.locks,
      fields: [...document.querySelectorAll('input,select,textarea')].map(el => ({ id: el.id, name: el.name, testId: el.dataset.testid, type: el.type, value: el.value, required: el.required, disabled: el.disabled, validationMessage: el.validationMessage, validity: Object.fromEntries(['valid', 'valueMissing', 'typeMismatch', 'patternMismatch', 'rangeUnderflow', 'rangeOverflow', 'stepMismatch', 'badInput', 'customError'].map(k => [k, el.validity[k]])) })),
      cards: document.querySelectorAll('[data-testid="task-card"]').length,
      alexLoad: document.querySelector('[data-testid="capacity-Alex"]')?.getAttribute('data-load'),
      saveDisabled: document.querySelector('[data-testid="save-task"]')?.disabled,
      alerts: [...document.querySelectorAll('[role="alert"]')].map(el => ({ text: el.textContent, hidden: el.hidden })),
      scripts: [...document.scripts].map(s => ({ src: s.src, type: s.type })), storage, storageError,
      events: window.diagnosticEvents ?? []
    };
  });
}

async function attach(page, result, instrumentLocks) {
  page.on('console', msg => result.console.push({ time: Date.now(), type: msg.type(), text: msg.text() }));
  page.on('pageerror', error => result.errors.push({ time: Date.now(), message: error.message, stack: error.stack }));
  page.on('requestfailed', req => result.network.push({ url: req.url(), failure: req.failure() }));
  page.on('response', res => result.network.push({ url: res.url(), status: res.status(), type: res.headers()['content-type'] }));
  await page.addInitScript(({ instrumentLocks }) => {
    window.diagnosticEvents = [];
    const record = (kind, data) => { const row = { at: performance.now(), kind, ...data }; window.diagnosticEvents.push(row); console.debug('DIAGNOSTIC_EVENT ' + JSON.stringify(row)); };
    for (const kind of ['input', 'change', 'invalid', 'submit', 'click']) document.addEventListener(kind, e => {
      if (kind === 'click' && !e.target.closest?.('[data-testid="save-task"]')) return;
      const el = e.target;
      record(kind, { id: el.id, name: el.name, value: el.value, validationMessage: el.validationMessage, defaultPrevented: e.defaultPrevented });
    }, true);
    if (instrumentLocks && navigator.locks) {
      const request = navigator.locks.request.bind(navigator.locks);
      navigator.locks.request = function (...args) {
        record('lock-request', { name: args[0] });
        const callback = args.pop();
        const wrapped = async lock => { record('lock-granted', { name: lock?.name }); try { const value = await callback(lock); record('lock-callback-completed', {}); return value; } catch (error) { record('lock-callback-error', { error: String(error) }); throw error; } };
        return request(...args, wrapped).then(value => { record('lock-resolved', {}); return value; }, error => { record('lock-rejected', { error: String(error) }); throw error; });
      };
    }
  }, { instrumentLocks });
}

async function fill(page) {
  await page.getByTestId('title-input').fill('Release readiness');
  await page.getByTestId('assignee-input').selectOption('Alex');
  await page.getByTestId('week-input').fill('2026-W50');
  await page.getByTestId('estimate-input').fill('30');
  await page.getByTestId('status-input').selectOption('active');
}

async function runProbe(browser, url, id, mode, instrumentLocks = false) {
  const result = { id, mode, instrumentLocks, console: [], errors: [], network: [], snapshots: [] };
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();
  try {
    if (mode !== 'exact') await attach(page, result, instrumentLocks);
    await page.goto(url, { waitUntil: 'networkidle' });
    if (mode !== 'exact') result.snapshots.push({ stage: 'initial', ...await snapshot(page) });
    await fill(page);
    if (mode !== 'exact') result.snapshots.push({ stage: 'before-click', ...await snapshot(page) });
    await page.getByTestId('save-task').click();
    result.harnessObservation = { visible_tasks: await page.getByTestId('task-card').count(), alex_load: await page.getByTestId('capacity-Alex').getAttribute('data-load'), alex_overloaded: await page.getByTestId('capacity-Alex').getAttribute('data-overloaded') };
    if (mode !== 'exact') {
      result.snapshots.push({ stage: 'after-click', ...await snapshot(page) });
      for (const delay of [50, 200, 1000]) { await page.waitForTimeout(delay); result.snapshots.push({ stage: `after-additional-${delay}ms`, ...await snapshot(page) }); }
      try { await page.getByTestId('task-card').first().waitFor({ state: 'visible', timeout: 3000 }); result.normalCompletion = true; } catch { result.normalCompletion = false; }
      result.snapshots.push({ stage: 'before-reload', ...await snapshot(page) });
      await page.screenshot({ path: path.join(output, id + '-before-reload.png'), fullPage: true });
    }
    await page.reload({ waitUntil: 'networkidle' });
    result.reloadCards = await page.getByTestId('task-card').count();
    result.snapshots.push({ stage: 'after-reload', ...await snapshot(page) });
    await page.screenshot({ path: path.join(output, id + '-after-reload.png'), fullPage: true });
  } catch (error) { result.probeError = { message: error.message, stack: error.stack }; }
  finally { await context.close(); }
  await json(id + '.json', result);
  console.log(JSON.stringify({ id, harness: result.harnessObservation, normalCompletion: result.normalCompletion, reloadCards: result.reloadCards, error: result.probeError?.message }));
  return result;
}

await mkdir(output, { recursive: true });
const temp = await mkdtemp('/tmp/professional-v2-browser-create-');
const browser = await chromium.launch({ executablePath: browserPath, headless: true });
await json(phase + '-environment.json', { startedAt: new Date().toISOString(), browserPath, browserVersion: browser.version(), playwrightVersion: JSON.parse(await readFile(path.join(base, 'evaluation/node_modules/playwright-core/package.json'), 'utf8')).version, node: process.version, temp, userProfile: 'new Playwright temporary profile; no persistent user profile or settings' });
try {
  if (phase === 'fixture') {
    const folder = path.join(temp, 'fixture'); await mkdir(folder); await writeFile(path.join(folder, 'index.html'), fixture); await writeFile(path.join(output, 'fixture.html'), fixture);
    const server = await serve(folder);
    try { for (const variant of ['sync', 'locks']) { const url = server.url + (variant === 'locks' ? '?locks' : ''); await runProbe(browser, url, `fixture-${variant}-exact`, 'exact'); await runProbe(browser, url, `fixture-${variant}-timeline`, 'timeline', true); } } finally { await server.close(); }
  } else if (phase === 'products') {
    const copied = [];
    for (const group of ['original', 'skill']) {
      const input = JSON.parse(await readFile(path.join(base, `results/formal-C-${group}-01/input.json`), 'utf8'));
      const folder = path.join(temp, group); await mkdir(folder);
      const files = [];
      for (const file of await readdir(input.workspace)) {
        if (!/\.(?:html|css|js|mjs|svg)$/.test(file) && file !== 'package.json') continue;
        const source = path.join(input.workspace, file), data = await readFile(source); await writeFile(path.join(folder, file), data);
        const after = await readFile(source);
        files.push({ file, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex'), sourceStableDuringCopy: data.equals(after) });
      }
      copied.push({ group, source: input.workspace, copiedAt: new Date().toISOString(), folder, files }); await json('product-copies.json', copied);
      const server = await serve(folder);
      try { await runProbe(browser, server.url, `${group}-exact`, 'exact'); await runProbe(browser, server.url, `${group}-timeline`, 'timeline', true); } finally { await server.close(); }
    }
  } else throw new Error('Use fixture or products');
} finally { await browser.close(); }
