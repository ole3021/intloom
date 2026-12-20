import { readFile, writeFile, mkdir, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const here = path.dirname(fileURLToPath(import.meta.url));
const base = path.resolve(here, '../../../..');
const inventory = JSON.parse(await readFile(path.join(here, 'inventory.json'), 'utf8'));
const consumer = inventory.consumer.directory;
const { chromium } = await import(pathToFileURL(path.join(consumer, 'node_modules/playwright-core/index.mjs')).href);
const fixtureRoot = await mkdtemp('/tmp/intloom-v2-c-capture-fixture-');
let fixture = await readFile(path.join(base, 'diagnostics/browser-create/fixture.html'), 'utf8');
fixture = fixture.replace("if(location.search.includes('locks'))", 'if(true)');
fixture = fixture.replace('show()};if(true)', `show();document.querySelector('[data-testid="save-task"]').remove();localStorage.setItem('fixture-save-node-removed','true')};if(true)`);
assert.ok(fixture.includes("localStorage.setItem('fixture-save-node-removed','true')"));
fixture = fixture.replace('<h1>', '<img src="logo.SVG" width="280" height="60" alt="Independent SVG fixture"><h1>');
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="280" height="60"><rect width="280" height="60" fill="#123a66"/><text x="14" y="38" fill="white" font-family="sans-serif" font-size="24">SVG fixture loaded</text></svg>';
await writeFile(path.join(fixtureRoot, 'index.html'), fixture);
await writeFile(path.join(fixtureRoot, 'logo.SVG'), svg);
await mkdir(path.join(here, 'capture-verification'), { recursive: true });
await writeFile(path.join(here, 'capture-verification/fixture.html'), fixture);
await writeFile(path.join(here, 'capture-verification/logo.SVG'), svg);
const report = { startedAt: new Date().toISOString(), kind: 'deterministic_installed_capture', modelRuns: 0, consumer, fixtureRoot, fixtureSha256: createHash('sha256').update(fixture).digest('hex'), fixtureSource: 'Independent diagnostic form; forced async Web Locks persistence, save node removal after commit, and uppercase SVG resource.', groups: [] };
const originalLaunch = chromium.launch.bind(chromium);

for (const p of inventory.installedVerification) {
  const network = [], imageStates = [], completionMarkers = [];
  chromium.launch = async (...args) => {
    const browser = await originalLaunch(...args), newPage = browser.newPage.bind(browser), close = browser.close.bind(browser);
    browser.newPage = async (...pageArgs) => { const page = await newPage(...pageArgs); page.on('response', response => { if (response.url().endsWith('/logo.SVG')) network.push({ url: response.url(), status: response.status(), contentType: response.headers()['content-type'] }); }); return page; };
    browser.close = async (...closeArgs) => { for (const context of browser.contexts()) for (const page of context.pages()) { imageStates.push(await page.locator('img').evaluateAll(images => images.map(image => ({ src: image.getAttribute('src'), complete: image.complete, width: image.naturalWidth, height: image.naturalHeight })))); completionMarkers.push(await page.evaluate(()=>localStorage.getItem('fixture-save-node-removed'))); } return close(...closeArgs); };
    return browser;
  };
  const output = path.join(here, 'capture-verification', p.group);
  const { capture } = await import(pathToFileURL(path.join(p.harness, 'visual.mjs')).href);
  let result;
  try { result = await capture(fixtureRoot, output); } finally { chromium.launch = originalLaunch; }
  const create = result.observations.find(o => o.type === 'create_task'), reload = result.observations.find(o => o.type === 'reload');
  assert.equal(result.available, true);
  assert.equal(result.observations.some(o => o.type === 'pageerror' || o.type === 'interaction_error'), false);
  assert.deepEqual(create, { type: 'create_task', visible_tasks: 1, alex_load: '30', alex_overloaded: 'true' });
  assert.deepEqual(reload, { type: 'reload', visible_tasks: 1 });
  assert.ok(network.length > 0 && network.every(r => r.status === 200 && r.contentType === 'image/svg+xml'));
  assert.ok(imageStates.flat().some(i => i.src === 'logo.SVG' && i.complete && i.width === 280 && i.height === 60));
  assert.ok(completionMarkers.includes('true'));
  const item = { group: p.group, package: p.package, passed: true, observations: result.observations, screenshots: result.screenshots, svgResponses: network, imageStates, saveNodeRemovedBeforeReload: completionMarkers.includes('true'), instrumentation: 'Read-only response events, pre-close image dimensions and fixture marker read; no app/lock/event wrapper or changed browser launch arguments.' };
  report.groups.push(item); await writeFile(path.join(output, 'result.json'), JSON.stringify(item, null, 2));
  console.log(JSON.stringify({ group: p.group, passed: true, create, reload, svg: imageStates.flat() }));
}
const loom = inventory.installedVerification.find(p => p.group === 'loom');
const exports = await import(pathToFileURL(loom.entry).href);
assert.ok(exports.inputSchema.safeParse({ caseId: 'C', workspace: fixtureRoot, logs: path.join(fixtureRoot, 'logs'), gitCommits: true }).success);
report.loomModuleImported = true;
report.completedAt = new Date().toISOString();
await writeFile(path.join(here, 'capture-verification/report.json'), JSON.stringify(report, null, 2));
